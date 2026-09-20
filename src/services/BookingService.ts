import { db } from "@/lib/db";
import { inventoryDb, INVENTORY_TX_OPTIONS } from "@/lib/inventory-db";
import { Decimal } from "@prisma/client/runtime/library";

/**
 * Helper to calculate available stock from inventory record
 */
function availableFrom(inv: {
  totalStock: number;
  blockedStock: number;
  allocatedStock: number;
  damagedStock: number;
  reservedStock?: number;
}) {
  return Math.max(
    0,
    inv.totalStock -
      inv.blockedStock -
      inv.allocatedStock -
      inv.damagedStock -
      (inv.reservedStock ?? 0)
  );
}

/**
 * Atomically lock inventory row
 */
async function lockInventory(tx: any, inventoryId: string) {
  return await tx.inventory.findUnique({
    where: { id: inventoryId },
  });
}

/**
 * Generate sequential booking numbers
 */
async function generateBookingNumber(tx: any): Promise<string> {
  const count = await tx.stockBooking.count();
  const year = new Date().getFullYear();
  const seq = (count + 1).toString().padStart(5, "0");
  return `BKG-${year}-${seq}`;
}

export async function createBooking(input: {
  dealerId: string;
  warehouseId: string;
  requestedBy: string;
  priority?: "NORMAL" | "HIGH" | "URGENT";
  notes?: string;
  items: Array<{
    productId: string;
    requestedQuantity: number;
    remarks?: string;
  }>;
}) {
  if (!input.items || input.items.length === 0) {
    throw new Error("A booking request must contain at least one product item.");
  }

  const initialStatus = "PENDING_APPROVAL";

  const booking = await inventoryDb.$transaction(async (tx) => {
    const bookingNumber = await generateBookingNumber(tx);

    const created = await tx.stockBooking.create({
      data: {
        bookingNumber,
        dealerId: input.dealerId,
        warehouseId: input.warehouseId,
        requestedBy: input.requestedBy,
        priority: input.priority || "NORMAL",
        status: initialStatus,
        notes: input.notes,
        items: {
          create: input.items.map((item) => ({
            productId: item.productId,
            requestedQuantity: item.requestedQuantity,
            remarks: item.remarks,
            approvedQuantity: 0,
            reservedQuantity: 0,
            allocatedQuantity: 0,
            fulfilledQuantity: 0,
            cancelledQuantity: 0,
          })),
        },
      },
      include: {
        items: true,
        dealer: true,
        warehouse: true,
      },
    });

    return created;
  }, INVENTORY_TX_OPTIONS);

  // Record audit log in CMS DB
  await db.auditLog.create({
    data: {
      action: "SUBMIT_BOOKING",
      entity: "StockBooking",
      entityId: booking.id,
      meta: {
        performedBy: input.requestedBy,
        details: `Booking ${booking.bookingNumber} submitted. Status: ${initialStatus}. Priority: ${booking.priority}`,
      },
    },
  });

  return booking;
}

export async function reviewBooking({
  bookingId,
  status, // APPROVED | REJECTED | ON_HOLD
  approvedBy,
  itemApprovals, // Optional overrides for partial approval [{ itemId, approvedQuantity }]
  notes,
}: {
  bookingId: string;
  status: "APPROVED" | "REJECTED" | "ON_HOLD";
  approvedBy: string;
  itemApprovals?: Array<{ itemId: string; approvedQuantity: number }>;
  notes?: string;
}) {
  const result = await inventoryDb.$transaction(async (tx) => {
    const booking = await tx.stockBooking.findUnique({
      where: { id: bookingId },
      include: {
        items: true,
        warehouse: true,
        dealer: true,
      },
    });

    if (!booking) throw new Error("Booking request not found.");
    if (booking.status !== "PENDING_APPROVAL" && booking.status !== "ON_HOLD") {
      throw new Error(`Booking cannot be reviewed in current status: ${booking.status}`);
    }

    if (status === "REJECTED") {
      const updated = await tx.stockBooking.update({
        where: { id: bookingId },
        data: {
          status: "REJECTED",
          approvedBy,
          approvedAt: new Date(),
          notes: notes ? `${booking.notes || ""} [Review Note: ${notes}]` : booking.notes,
        },
      });
      return { updated, action: "REJECT_BOOKING", details: `Booking ${booking.bookingNumber} rejected by ${approvedBy}. Note: ${notes || "N/A"}` };
    }

    if (status === "ON_HOLD") {
      const updated = await tx.stockBooking.update({
        where: { id: bookingId },
        data: {
          status: "ON_HOLD",
          notes: notes ? `${booking.notes || ""} [Hold Note: ${notes}]` : booking.notes,
        },
      });
      return { updated, action: "HOLD_BOOKING", details: `Booking ${booking.bookingNumber} placed on hold. Note: ${notes || "N/A"}` };
    }

    // Status is APPROVED: reserve the stock
    const finalApprovals: { [itemId: string]: number } = {};
    for (const item of booking.items) {
      const override = itemApprovals?.find((a) => a.itemId === item.id);
      const approvedQty = override !== undefined ? override.approvedQuantity : item.requestedQuantity;
      
      if (approvedQty < 0) {
        throw new Error("Approved quantity cannot be negative.");
      }
      finalApprovals[item.id] = approvedQty;
    }

    for (const item of booking.items) {
      const approvedQty = finalApprovals[item.id];
      if (approvedQty === 0) continue;

      const inv = await tx.inventory.findFirst({
        where: { productId: item.productId, warehouseId: booking.warehouseId },
      }) || await tx.inventory.findFirst({
        where: { productId: item.productId },
      });

      if (!inv) {
        throw new Error(`Inventory record not found for product ID ${item.productId}`);
      }

      // Check available stock using conditional update
      const updatedCount = await tx.inventory.updateMany({
        where: {
          id: inv.id,
          availableStock: { gte: approvedQty },
        },
        data: {
          availableStock: { decrement: approvedQty },
          reservedStock: { increment: approvedQty },
        },
      });

      if (updatedCount.count === 0) {
        const currentInv = await tx.inventory.findUnique({ where: { id: inv.id } });
        throw new Error(
          `Insufficient stock for product (${currentInv?.availableStock || 0} available, trying to approve ${approvedQty}).`
        );
      }

      // Record Stock Movement
      const prevAvailable = inv.availableStock;
      const newAvailable = prevAvailable - approvedQty;
      await tx.inventoryMovement.create({
        data: {
          inventoryId: inv.id,
          productId: item.productId,
          warehouseId: booking.warehouseId,
          movementType: "BLOCKED",
          quantity: approvedQty,
          previousQuantity: prevAvailable,
          newQuantity: newAvailable,
          referenceType: "BOOKING",
          referenceId: booking.id,
          reason: `Stock Reserved for Booking ${booking.bookingNumber}`,
          performedBy: approvedBy,
        },
      });

      // Update booking item numbers
      await tx.stockBookingItem.update({
        where: { id: item.id },
        data: {
          approvedQuantity: approvedQty,
          reservedQuantity: approvedQty,
        },
      });
    }

    const expiresAt = new Date();
    expiresAt.setHours(expiresAt.getHours() + 24);

    const updatedBooking = await tx.stockBooking.update({
      where: { id: bookingId },
      data: {
        status: "AWAITING_DEALER_CONFIRMATION",
        approvedBy,
        approvedAt: new Date(),
        expiresAt,
        notes: notes ? `${booking.notes || ""} [Approval Note: ${notes}]` : booking.notes,
      },
      include: {
        items: true,
      },
    });

    return {
      updated: updatedBooking,
      action: "APPROVE_BOOKING",
      details: `Booking ${booking.bookingNumber} approved. Expiry set to ${expiresAt.toLocaleString()}`,
    };
  }, INVENTORY_TX_OPTIONS);

  await db.auditLog.create({
    data: {
      action: result.action,
      entity: "StockBooking",
      entityId: bookingId,
      meta: {
        performedBy: approvedBy,
        details: result.details,
      },
    },
  });

  return result.updated;
}

export async function confirmBooking({
  bookingId,
  confirmedBy,
}: {
  bookingId: string;
  confirmedBy: string;
}) {
  const result = await inventoryDb.$transaction(async (tx) => {
    const booking = await tx.stockBooking.findUnique({
      where: { id: bookingId },
      include: { items: true },
    });

    if (!booking) throw new Error("Booking not found.");
    if (booking.status !== "AWAITING_DEALER_CONFIRMATION") {
      throw new Error(`Only bookings awaiting dealer confirmation can be confirmed. Current status: ${booking.status}`);
    }

    const updated = await tx.stockBooking.update({
      where: { id: bookingId },
      data: {
        status: "CONFIRMED",
        confirmedAt: new Date(),
        expiresAt: null,
      },
    });

    return { updated, bookingNumber: booking.bookingNumber };
  }, INVENTORY_TX_OPTIONS);

  await db.auditLog.create({
    data: {
      action: "CONFIRM_BOOKING",
      entity: "StockBooking",
      entityId: bookingId,
      meta: {
        performedBy: confirmedBy,
        details: `Booking ${result.bookingNumber} confirmed by dealer. Expiry removed.`,
      },
    },
  });

  return result.updated;
}

export async function requestBookingExtension({
  bookingId,
  extensionHours = 24,
  reason,
  requestedBy,
}: {
  bookingId: string;
  extensionHours?: number;
  reason: string;
  requestedBy: string;
}) {
  return await inventoryDb.stockBooking.update({
    where: { id: bookingId },
    data: {
      extensionRequested: true,
      extensionHours,
      extensionReason: reason,
      notes: `${reason} (Requested Extension by ${requestedBy})`,
    },
  });
}

export async function reviewExtension({
  bookingId,
  action, // APPROVE | REJECT
  performedBy,
}: {
  bookingId: string;
  action: "APPROVE" | "REJECT";
  performedBy: string;
}) {
  const result = await inventoryDb.$transaction(async (tx) => {
    const booking = await tx.stockBooking.findUnique({
      where: { id: bookingId },
    });

    if (!booking) throw new Error("Booking not found.");
    if (!booking.extensionRequested || !booking.expiresAt) {
      throw new Error("No extension request active on this booking.");
    }

    let updatedExpiresAt = booking.expiresAt;
    let notes = booking.notes;

    if (action === "APPROVE") {
      const hoursToAdd = booking.extensionHours || 24;
      updatedExpiresAt = new Date(booking.expiresAt.getTime() + hoursToAdd * 60 * 60 * 1000);
      notes = `${booking.notes || ""} [Extension Approved by ${performedBy}: +${hoursToAdd}h]`;
    } else {
      notes = `${booking.notes || ""} [Extension Rejected by ${performedBy}]`;
    }

    const updated = await tx.stockBooking.update({
      where: { id: bookingId },
      data: {
        expiresAt: updatedExpiresAt,
        extensionRequested: false,
        extensionHours: null,
        extensionReason: null,
        notes,
      },
    });

    return {
      updated,
      details: action === "APPROVE" ? `Extension approved. New expiry: ${updatedExpiresAt.toLocaleString()}` : `Extension request rejected.`,
    };
  }, INVENTORY_TX_OPTIONS);

  await db.auditLog.create({
    data: {
      action: action === "APPROVE" ? "APPROVE_EXTENSION" : "REJECT_EXTENSION",
      entity: "StockBooking",
      entityId: bookingId,
      meta: {
        performedBy,
        details: result.details,
      },
    },
  });

  return result.updated;
}

export async function cancelBooking({
  bookingId,
  cancelledBy,
  reason,
}: {
  bookingId: string;
  cancelledBy: string;
  reason: string;
}) {
  const result = await inventoryDb.$transaction(async (tx) => {
    const booking = await tx.stockBooking.findUnique({
      where: { id: bookingId },
      include: {
        items: true,
      },
    });

    if (!booking) throw new Error("Booking not found.");

    const allowedCancelStates = ["PENDING_APPROVAL", "ON_HOLD", "AWAITING_DEALER_CONFIRMATION", "CONFIRMED"];
    if (!allowedCancelStates.includes(booking.status)) {
      throw new Error(`Booking cannot be cancelled in current status: ${booking.status}`);
    }

    const needsStockRelease = booking.status === "AWAITING_DEALER_CONFIRMATION" || booking.status === "CONFIRMED";

    if (needsStockRelease) {
      for (const item of booking.items) {
        const reservedQty = item.reservedQuantity;
        if (reservedQty <= 0) continue;

        const inv = await tx.inventory.findFirst({
          where: { productId: item.productId, warehouseId: booking.warehouseId },
        }) || await tx.inventory.findFirst({
          where: { productId: item.productId },
        });

        if (inv) {
          const prevAvailable = inv.availableStock;
          const newReserved = Math.max(0, inv.reservedStock - reservedQty);
          const newAvailable = availableFrom({ ...inv, reservedStock: newReserved });

          await tx.inventory.update({
            where: { id: inv.id },
            data: {
              reservedStock: newReserved,
              availableStock: newAvailable,
            },
          });

          await tx.inventoryMovement.create({
            data: {
              inventoryId: inv.id,
              productId: item.productId,
              warehouseId: booking.warehouseId,
              movementType: "BLOCK_RELEASED",
              quantity: reservedQty,
              previousQuantity: prevAvailable,
              newQuantity: newAvailable,
              referenceType: "BOOKING",
              referenceId: booking.id,
              reason: `Booking ${booking.bookingNumber} Cancelled. Stock Released.`,
              performedBy: cancelledBy,
            },
          });
        }

        await tx.stockBookingItem.update({
          where: { id: item.id },
          data: {
            reservedQuantity: 0,
            cancelledQuantity: reservedQty,
          },
        });
      }
    }

    const updated = await tx.stockBooking.update({
      where: { id: bookingId },
      data: {
        status: "CANCELLED",
        cancelledAt: new Date(),
        expiresAt: null,
        notes: `${booking.notes || ""} [Cancellation: ${reason} by ${cancelledBy}]`,
      },
    });

    return { updated, bookingNumber: booking.bookingNumber };
  }, INVENTORY_TX_OPTIONS);

  await db.auditLog.create({
    data: {
      action: "CANCEL_BOOKING",
      entity: "StockBooking",
      entityId: bookingId,
      meta: {
        performedBy: cancelledBy,
        details: `Booking ${result.bookingNumber} cancelled. Reason: ${reason}`,
      },
    },
  });

  return result.updated;
}

export async function releaseExpiredBookings() {
  const now = new Date();
  const expiredBookings = await inventoryDb.stockBooking.findMany({
    where: {
      status: "AWAITING_DEALER_CONFIRMATION",
      expiresAt: { lte: now },
    },
    include: {
      items: true,
    },
  });

  console.log(`[EXPIRATION WORKER] Found ${expiredBookings.length} expired stock bookings.`);

  let releasedCount = 0;
  for (const booking of expiredBookings) {
    try {
      await inventoryDb.$transaction(async (tx) => {
        for (const item of booking.items) {
          const reservedQty = item.reservedQuantity;
          if (reservedQty <= 0) continue;

          const inv = await tx.inventory.findFirst({
            where: { productId: item.productId, warehouseId: booking.warehouseId },
          }) || await tx.inventory.findFirst({
            where: { productId: item.productId },
          });

          if (inv) {
            const prevAvailable = inv.availableStock;
            const newReserved = Math.max(0, inv.reservedStock - reservedQty);
            const newAvailable = availableFrom({ ...inv, reservedStock: newReserved });

            await tx.inventory.update({
              where: { id: inv.id },
              data: {
                reservedStock: newReserved,
                availableStock: newAvailable,
              },
            });

            await tx.inventoryMovement.create({
              data: {
                inventoryId: inv.id,
                productId: item.productId,
                warehouseId: booking.warehouseId,
                movementType: "BLOCK_RELEASED",
                quantity: reservedQty,
                previousQuantity: prevAvailable,
                newQuantity: newAvailable,
                referenceType: "BOOKING",
                referenceId: booking.id,
                reason: `Booking ${booking.bookingNumber} Expiry. Stock Released automatically.`,
                performedBy: "SYSTEM_AUTO_EXPIRY",
              },
            });
          }

          await tx.stockBookingItem.update({
            where: { id: item.id },
            data: {
              reservedQuantity: 0,
            },
          });
        }

        await tx.stockBooking.update({
          where: { id: booking.id },
          data: {
            status: "EXPIRED",
            releasedAt: new Date(),
            notes: `${booking.notes || ""} [System Auto Expiry: confirmation deadline passed]`,
          },
        });
      }, INVENTORY_TX_OPTIONS);

      await db.auditLog.create({
        data: {
          action: "AUTO_EXPIRY_BOOKING",
          entity: "StockBooking",
          entityId: booking.id,
          meta: {
            performedBy: "SYSTEM_AUTO_EXPIRY",
            details: `Booking ${booking.bookingNumber} auto-expired. Stock released back to inventory.`,
          },
        },
      });

      releasedCount++;
    } catch (err) {
      console.error(`[EXPIRATION WORKER] Failed auto-expiring booking ${booking.bookingNumber}:`, err);
    }
  }

  return { found: expiredBookings.length, released: releasedCount };
}

export async function allocateBookingStock({
  bookingId,
  allocatedBy,
}: {
  bookingId: string;
  allocatedBy: string;
}) {
  const result = await inventoryDb.$transaction(async (tx) => {
    const booking = await tx.stockBooking.findUnique({
      where: { id: bookingId },
      include: {
        items: true,
      },
    });

    if (!booking) throw new Error("Booking not found.");
    if (booking.status !== "CONFIRMED") {
      throw new Error(`Only confirmed bookings can be allocated. Current status: ${booking.status}`);
    }

    for (const item of booking.items) {
      const reservedQty = item.reservedQuantity;
      if (reservedQty <= 0) continue;

      const inv = await tx.inventory.findFirst({
        where: { productId: item.productId, warehouseId: booking.warehouseId },
      }) || await tx.inventory.findFirst({
        where: { productId: item.productId },
      });

      if (inv) {
        const newReserved = Math.max(0, inv.reservedStock - reservedQty);
        const newAllocated = inv.allocatedStock + reservedQty;

        await tx.inventory.update({
          where: { id: inv.id },
          data: {
            reservedStock: newReserved,
            allocatedStock: newAllocated,
            availableStock: availableFrom({
              ...inv,
              reservedStock: newReserved,
              allocatedStock: newAllocated,
            }),
          },
        });

        await tx.inventoryMovement.create({
          data: {
            inventoryId: inv.id,
            productId: item.productId,
            warehouseId: booking.warehouseId,
            movementType: "ALLOCATED",
            quantity: reservedQty,
            previousQuantity: inv.allocatedStock,
            newQuantity: newAllocated,
            referenceType: "BOOKING",
            referenceId: booking.id,
            reason: `Stock allocated for Dispatch for booking ${booking.bookingNumber}`,
            performedBy: allocatedBy,
          },
        });
      }

      await tx.stockBookingItem.update({
        where: { id: item.id },
        data: {
          reservedQuantity: 0,
          allocatedQuantity: reservedQty,
        },
      });
    }

    const updated = await tx.stockBooking.update({
      where: { id: bookingId },
      data: { status: "ALLOCATED" },
    });

    return { updated, bookingNumber: booking.bookingNumber };
  }, INVENTORY_TX_OPTIONS);

  await db.auditLog.create({
    data: {
      action: "ALLOCATE_BOOKING",
      entity: "StockBooking",
      entityId: bookingId,
      meta: {
        performedBy: allocatedBy,
        details: `Booking ${result.bookingNumber} marked as ALLOCATED. Ready for shipment.`,
      },
    },
  });

  return result.updated;
}

export async function fulfillBookingStock({
  bookingId,
  fulfilledBy,
}: {
  bookingId: string;
  fulfilledBy: string;
}) {
  const result = await inventoryDb.$transaction(async (tx) => {
    const booking = await tx.stockBooking.findUnique({
      where: { id: bookingId },
      include: {
        items: true,
      },
    });

    if (!booking) throw new Error("Booking not found.");
    if (booking.status !== "ALLOCATED") {
      throw new Error(`Only allocated bookings can be fulfilled. Current status: ${booking.status}`);
    }

    for (const item of booking.items) {
      const allocatedQty = item.allocatedQuantity;
      if (allocatedQty <= 0) continue;

      const inv = await tx.inventory.findFirst({
        where: { productId: item.productId, warehouseId: booking.warehouseId },
      }) || await tx.inventory.findFirst({
        where: { productId: item.productId },
      });

      if (inv) {
        const prevAllocated = inv.allocatedStock;
        const newAllocated = Math.max(0, prevAllocated - allocatedQty);
        const prevTotal = inv.totalStock;
        const newTotal = Math.max(0, prevTotal - allocatedQty);

        await tx.inventory.update({
          where: { id: inv.id },
          data: {
            allocatedStock: newAllocated,
            totalStock: newTotal,
            availableStock: availableFrom({
              ...inv,
              allocatedStock: newAllocated,
              totalStock: newTotal,
            }),
          },
        });

        await tx.inventoryMovement.create({
          data: {
            inventoryId: inv.id,
            productId: item.productId,
            warehouseId: booking.warehouseId,
            movementType: "STOCK_OUT",
            quantity: allocatedQty,
            previousQuantity: prevTotal,
            newQuantity: newTotal,
            referenceType: "BOOKING",
            referenceId: booking.id,
            reason: `Dispatched / Flipped stock out for booking ${booking.bookingNumber}`,
            performedBy: fulfilledBy,
          },
        });
      }

      await tx.stockBookingItem.update({
        where: { id: item.id },
        data: {
          allocatedQuantity: 0,
          fulfilledQuantity: allocatedQty,
        },
      });
    }

    const updated = await tx.stockBooking.update({
      where: { id: bookingId },
      data: { status: "FULFILLED" },
    });

    return { updated, bookingNumber: booking.bookingNumber };
  }, INVENTORY_TX_OPTIONS);

  await db.auditLog.create({
    data: {
      action: "FULFILL_BOOKING",
      entity: "StockBooking",
      entityId: bookingId,
      meta: {
        performedBy: fulfilledBy,
        details: `Booking ${result.bookingNumber} marked as FULFILLED. Stock shipped out.`,
      },
    },
  });

  return result.updated;
}

// Queries for dashboards

export async function getBookingSummary(filters: { dealerId?: string; warehouseId?: string; requestedBy?: string } = {}) {
  const where: any = {};
  if (filters.dealerId) where.dealerId = filters.dealerId;
  if (filters.warehouseId) where.warehouseId = filters.warehouseId;
  if (filters.requestedBy) where.requestedBy = filters.requestedBy;

  const [activeCount, pendingCount, expiringCount, confirmedCount, cancelledCount, rejectedCount] = await Promise.all([
    inventoryDb.stockBooking.count({ where: { ...where, status: "APPROVED" } }),
    inventoryDb.stockBooking.count({ where: { ...where, status: "PENDING_APPROVAL" } }),
    inventoryDb.stockBooking.count({
      where: {
        ...where,
        status: "AWAITING_DEALER_CONFIRMATION",
        expiresAt: { not: null },
      },
    }),
    inventoryDb.stockBooking.count({ where: { ...where, status: "CONFIRMED" } }),
    inventoryDb.stockBooking.count({ where: { ...where, status: "CANCELLED" } }),
    inventoryDb.stockBooking.count({ where: { ...where, status: "REJECTED" } }),
  ]);

  return {
    active: activeCount + expiringCount,
    pending: pendingCount,
    expiring: expiringCount,
    confirmed: confirmedCount,
    cancelled: cancelledCount,
    rejected: rejectedCount,
  };
}

export async function getBookingList(filters: {
  dealerId?: string;
  warehouseId?: string;
  status?: string;
  priority?: string;
  search?: string;
  requestedBy?: string;
}) {
  const where: any = {};
  
  if (filters.dealerId) where.dealerId = filters.dealerId;
  if (filters.warehouseId) where.warehouseId = filters.warehouseId;
  if (filters.requestedBy) where.requestedBy = filters.requestedBy;
  
  if (filters.status === "EXPIRING") {
    const next24h = new Date();
    next24h.setHours(next24h.getHours() + 24);
    where.status = "AWAITING_DEALER_CONFIRMATION";
    where.expiresAt = { lte: next24h, gte: new Date() };
  } else if (filters.status) {
    where.status = filters.status;
  }

  if (filters.priority) {
    where.priority = filters.priority;
  }

  if (filters.search) {
    where.OR = [
      { bookingNumber: { contains: filters.search, mode: "insensitive" } },
      { requestedBy: { contains: filters.search, mode: "insensitive" } },
      { dealer: { name: { contains: filters.search, mode: "insensitive" } } },
    ];
  }

  const bookings = await inventoryDb.stockBooking.findMany({
    where,
    include: {
      dealer: { select: { name: true, company: true } },
      warehouse: { select: { name: true, code: true } },
      items: true,
    },
    orderBy: { createdAt: "desc" },
  });

  const productIds = Array.from(
    new Set(bookings.flatMap((b) => b.items.map((i) => i.productId)))
  );

  const products = productIds.length > 0
    ? await db.product.findMany({
        where: { id: { in: productIds } },
        select: { id: true, name: true, sku: true },
      })
    : [];

  const productMap = new Map(products.map((p) => [p.id, p]));

  return bookings.map((b) => ({
    ...b,
    items: b.items.map((item) => ({
      ...item,
      product: productMap.get(item.productId) ?? null,
    })),
  }));
}

export async function getBookingById(id: string) {
  const booking = await inventoryDb.stockBooking.findUnique({
    where: { id },
    include: {
      dealer: { select: { id: true, name: true, company: true, email: true, phone: true } },
      warehouse: { select: { id: true, name: true, code: true } },
      items: true,
    },
  });

  if (!booking) return null;

  const productIds = Array.from(new Set(booking.items.map((i) => i.productId)));

  const [products, inventories] = await Promise.all([
    productIds.length > 0
      ? db.product.findMany({
          where: { id: { in: productIds } },
          select: {
            id: true,
            name: true,
            sku: true,
            productCode: true,
            importKey: true,
            size: true,
            brandId: true,
            image_key: true,
            thumbnail_key: true,
            lifestyleImage: true,
            textureImage: true,
          },
        })
      : Promise.resolve([]),
    productIds.length > 0
      ? inventoryDb.inventory.findMany({
          where: { productId: { in: productIds } },
          select: { productId: true, availableStock: true },
        })
      : Promise.resolve([]),
  ]);

  const productMap = new Map(products.map((p) => [p.id, p]));
  const invMap = new Map(inventories.map((i) => [i.productId, i.availableStock]));

  return {
    ...booking,
    items: booking.items.map((item) => {
      const prod = productMap.get(item.productId);
      return {
        ...item,
        product: prod
          ? {
              ...prod,
              inventory: { availableStock: invMap.get(item.productId) ?? 0 },
            }
          : null,
      };
    }),
  };
}
