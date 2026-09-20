import { db } from "@/lib/db";
import { inventoryDb, INVENTORY_TX_OPTIONS } from "@/lib/inventory-db";
import { createShipment, receiveShipmentStock, advanceShipmentStatus as advanceShipmentStatusRaw } from "@/services/ShipmentService";
import { sendNotificationsToUsers } from "@/services/NotificationService";
import { blockScopeClause, type BlockViewer } from "@/services/BlockQueryService";
import { deriveProcurementStatus, computeProcurementPriority, type ProcurementStatus } from "@/lib/procurementStatus";
import {
  AppError,
  assertPermission,
  canManageProcurement,
  ACTIVE_BLOCK_STATUSES,
  isShowroomScoped,
  type Role,
} from "@/lib/permissions";

export { deriveProcurementStatus, computeProcurementPriority, type ProcurementStatus };

/** Sidebar badge count — how many open shortages are waiting to be ordered. */
export async function getNeedToOrderCount(viewer: BlockViewer): Promise<number> {
  return inventoryDb.stockBlock.count({
    where: {
      AND: [
        blockScopeClause(viewer),
        { shortageQuantity: { gt: 0 } },
        { procurementShipmentItemId: null },
        { status: { in: [...ACTIVE_BLOCK_STATUSES] } },
      ],
    },
  });
}

function assertCanManageProcurement(role: string) {
  assertPermission(
    canManageProcurement(role as Role),
    "Only a Manager or Super Admin can manage procurement."
  );
}

// ————————————————————————————————————————————————
// Need to Order — reads
// ————————————————————————————————————————————————

export interface NeedToOrderFilters {
  search?: string;
  productId?: string;
  brandId?: string;
  showroomId?: string;
  priority?: "URGENT" | "NORMAL";
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
  sort?: string;
}

const NEED_TO_ORDER_SELECT = {
  id: true,
  block_number: true,
  status: true,
  quantity: true,
  shortageQuantity: true,
  createdAt: true,
  showroomId: true,
  productId: true,
  inventory: {
    select: {
      totalStock: true,
    },
  },
} as const;

function needToOrderSort(sort?: string): any {
  switch (sort) {
    case "shortage_desc":
      return { shortageQuantity: "desc" };
    case "oldest":
      return { createdAt: "asc" };
    default:
      return { createdAt: "desc" };
  }
}

export async function getNeedToOrderList(filters: NeedToOrderFilters, viewer: BlockViewer) {
  const limit = Math.min(Math.max(filters.limit || 20, 1), 100);
  const page = Math.max(filters.page || 1, 1);
  const skip = (page - 1) * limit;

  const and: any[] = [
    blockScopeClause(viewer),
    { shortageQuantity: { gt: 0 } },
    { procurementShipmentItemId: null },
    { status: { in: [...ACTIVE_BLOCK_STATUSES] } },
  ];

  if (filters.productId) and.push({ productId: filters.productId });

  if (filters.brandId) {
    const brandProducts = await db.product.findMany({
      where: { brandId: filters.brandId, deletedAt: null },
      select: { id: true },
    });
    and.push({ productId: { in: brandProducts.map((p) => p.id) } });
  }

  if (filters.showroomId && !isShowroomScoped(viewer.role)) and.push({ showroomId: filters.showroomId });

  const q = (filters.search || "").trim();
  if (q.length >= 2) {
    const matchingProducts = await db.product.findMany({
      where: {
        deletedAt: null,
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { sku: { contains: q, mode: "insensitive" } },
          { productCode: { contains: q, mode: "insensitive" } },
        ],
      },
      select: { id: true },
    });
    const pIds = matchingProducts.map((p) => p.id);
    const like = { contains: q, mode: "insensitive" as const };
    and.push({
      OR: [
        { block_number: like },
        ...(pIds.length > 0 ? [{ productId: { in: pIds } }] : []),
      ],
    });
  }

  const createdAt: any = {};
  if (filters.from) {
    const d = new Date(filters.from);
    if (!Number.isNaN(d.getTime())) createdAt.gte = d;
  }
  if (filters.to) {
    const d = new Date(filters.to);
    if (!Number.isNaN(d.getTime())) {
      d.setHours(23, 59, 59, 999);
      createdAt.lte = d;
    }
  }
  if (Object.keys(createdAt).length > 0) and.push({ createdAt });

  const where = { AND: and };

  const [rows, total] = await Promise.all([
    inventoryDb.stockBlock.findMany({
      where,
      select: NEED_TO_ORDER_SELECT,
      orderBy: needToOrderSort(filters.sort),
      skip,
      take: limit,
    }),
    inventoryDb.stockBlock.count({ where }),
  ]);

  const productIds = Array.from(new Set(rows.map((r) => r.productId).filter(Boolean)));
  const showroomIds = Array.from(new Set(rows.map((r) => r.showroomId).filter(Boolean) as string[]));

  const [products, showrooms] = await Promise.all([
    productIds.length > 0
      ? db.product.findMany({
          where: { id: { in: productIds } },
          select: {
            id: true,
            name: true,
            sku: true,
            productCode: true,
            size: true,
            brand: { select: { id: true, name: true } },
          },
        })
      : [],
    showroomIds.length > 0
      ? db.showroom.findMany({
          where: { id: { in: showroomIds } },
          select: { id: true, name: true, city: true },
        })
      : [],
  ]);

  const productMap = new Map(products.map((p) => [p.id, p]));
  const showroomMap = new Map(showrooms.map((s) => [s.id, s]));

  let items = rows.map((r) =>
    serialiseNeedToOrderRow(
      r,
      productMap.get(r.productId) ?? null,
      r.showroomId ? showroomMap.get(r.showroomId) ?? null : null
    )
  );
  if (filters.priority) items = items.filter((r) => r.priority === filters.priority);

  return {
    items,
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

function serialiseNeedToOrderRow(b: any, product: any = null, showroom: any = null) {
  return {
    blockId: b.id as string,
    blockNumber: b.block_number as string | null,
    status: b.status as string,
    requestedQuantity: b.quantity as number,
    availableQuantity: Math.max(0, b.quantity - b.shortageQuantity),
    shortageQuantity: b.shortageQuantity as number,
    physicalStock: b.inventory?.totalStock ?? 0,
    priority: computeProcurementPriority({ status: b.status, createdAt: b.createdAt }),
    createdAt: b.createdAt?.toISOString() ?? null,
    showroom: showroom ?? null,
    product: product
      ? {
          id: product.id,
          name: product.name,
          productNumber: product.sku || product.productCode || "—",
          size: product.size,
          brand: product.brand ?? null,
        }
      : null,
  };
}

/** Dashboard tiles — every count is a live aggregate, no placeholder numbers (spec §11). */
export async function getProcurementDashboardSummary(viewer: BlockViewer) {
  const scope = blockScopeClause(viewer);

  const openShortageWhere = {
    AND: [scope, { shortageQuantity: { gt: 0 } }, { procurementShipmentItemId: null }, { status: { in: [...ACTIVE_BLOCK_STATUSES] } }],
  };

  const [needToOrder, needToOrderProducts, pendingPurchase, inTransitOnly, receivedAgg] = await Promise.all([
    inventoryDb.stockBlock.aggregate({
      where: openShortageWhere,
      _sum: { shortageQuantity: true },
      _count: { _all: true },
    }),
    inventoryDb.stockBlock.groupBy({ by: ["productId"], where: openShortageWhere }),
    inventoryDb.shipmentItem.aggregate({
      where: { shipment: { status: "EXPECTED" } },
      _sum: { expectedQuantity: true },
    }),
    inventoryDb.shipmentItem.aggregate({
      where: { shipment: { status: { in: ["DISPATCHED", "IN_TRANSIT", "ARRIVED", "RECEIVING"] } } },
      _sum: { expectedQuantity: true },
    }),
    inventoryDb.shipmentItem.aggregate({
      where: { status: { in: ["RECEIVED", "PARTIALLY_RECEIVED"] } },
      _sum: { receivedQuantity: true },
    }),
  ]);

  return {
    needToOrderProducts: needToOrderProducts.length,
    needToOrderBoxes: needToOrder._sum.shortageQuantity ?? 0,
    needToOrderBlocks: needToOrder._count._all,
    pendingPurchaseBoxes: pendingPurchase._sum.expectedQuantity ?? 0,
    inTransitBoxes: inTransitOnly._sum.expectedQuantity ?? 0,
    receivedBoxes: receivedAgg._sum.receivedQuantity ?? 0,
  };
}

// ————————————————————————————————————————————————
// Purchase orders — reads
// ————————————————————————————————————————————————

export interface ProcurementOrderFilters {
  search?: string;
  status?: string; // ORDERED | IN_TRANSIT | RECEIVED | CANCELLED (maps onto Shipment.status groups)
  page?: number;
  limit?: number;
}

const ORDER_STATUS_GROUPS: Record<string, readonly string[]> = {
  ORDERED: ["EXPECTED"],
  IN_TRANSIT: ["DISPATCHED", "IN_TRANSIT", "ARRIVED", "RECEIVING"],
  RECEIVED: ["RECEIVED", "PARTIALLY_RECEIVED"],
  CANCELLED: ["CANCELLED"],
};

export async function getProcurementOrdersList(filters: ProcurementOrderFilters) {
  const limit = Math.min(Math.max(filters.limit || 20, 1), 100);
  const page = Math.max(filters.page || 1, 1);
  const skip = (page - 1) * limit;

  const and: any[] = [];
  if (filters.status && ORDER_STATUS_GROUPS[filters.status]) {
    and.push({ status: { in: [...ORDER_STATUS_GROUPS[filters.status]] } });
  }
  const q = (filters.search || "").trim();

  let productIdFilter: string[] | undefined;
  if (q.length >= 2) {
    const matchingProducts = await db.product.findMany({
      where: { name: { contains: q, mode: "insensitive" } },
      select: { id: true },
      take: 200,
    });
    productIdFilter = matchingProducts.map((p) => p.id);
  }

  if (q.length >= 2) {
    const like = { contains: q, mode: "insensitive" as const };
    and.push({
      OR: [
        { shipmentNumber: like },
        { supplier: like },
        { purchaseReference: like },
        ...(productIdFilter && productIdFilter.length > 0
          ? [{ items: { some: { productId: { in: productIdFilter } } } }]
          : []),
      ],
    });
  }

  const where = and.length ? { AND: and } : {};

  const [rows, total] = await Promise.all([
    inventoryDb.shipment.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
      include: {
        warehouse: { select: { id: true, name: true, code: true } },
        items: {
          include: {
            blocks: { select: { id: true, block_number: true, showroomId: true } },
          },
        },
      },
    }),
    inventoryDb.shipment.count({ where }),
  ]);

  const productIds = Array.from(new Set(rows.flatMap((s) => s.items.map((i) => i.productId))));
  const products = productIds.length
    ? await db.product.findMany({
        where: { id: { in: productIds } },
        select: { id: true, name: true, sku: true, productCode: true, size: true },
      })
    : [];
  const productById = new Map(products.map((p) => [p.id, p]));

  const items = rows.map((shipment) => ({
    ...shipment,
    items: shipment.items.map((item) => ({
      ...item,
      product: productById.get(item.productId) ?? null,
    })),
  }));

  return {
    items,
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

// ————————————————————————————————————————————————
// Purchase orders — writes
// ————————————————————————————————————————————————

async function nextPurchaseOrderNumber(): Promise<string> {
  const year = new Date().getFullYear();
  const count = await inventoryDb.shipment.count({ where: { shipmentNumber: { startsWith: `PO-${year}-` } } });
  return `PO-${year}-${String(count + 1).padStart(6, "0")}`;
}

async function recordProcurementAudit({
  action,
  shipmentId,
  userId,
  userName,
  role,
  meta,
}: {
  action: string;
  shipmentId: string;
  userId?: string | null;
  userName: string;
  role?: string | null;
  meta?: Record<string, unknown>;
}) {
  await db.auditLog.create({
    data: {
      action,
      entity: "Shipment",
      entityId: shipmentId,
      userId: userId || null,
      roleAtTime: role || null,
      meta: { performedBy: userName, ...(meta || {}) },
    },
  });
}

export async function createPurchaseOrder({
  blockIds,
  supplier,
  purchaseReference,
  expectedDate,
  warehouseId,
  remarks,
  performedBy,
  performedById,
  role,
}: {
  blockIds: string[];
  supplier?: string;
  purchaseReference?: string;
  expectedDate?: Date;
  warehouseId?: string;
  remarks?: string;
  performedBy: string;
  performedById?: string | null;
  role: string;
}) {
  assertCanManageProcurement(role);
  if (!blockIds || blockIds.length === 0) {
    throw new AppError("Select at least one shortage to order.", 400, "VALIDATION");
  }

  const blocks = await inventoryDb.stockBlock.findMany({
    where: { id: { in: blockIds } },
    select: {
      id: true,
      block_number: true,
      productId: true,
      shortageQuantity: true,
      procurementShipmentItemId: true,
      inventory: { select: { warehouseId: true } },
    },
  });
  if (blocks.length !== blockIds.length) {
    throw new AppError("One or more selected blocks were not found.", 404, "NOT_FOUND");
  }
  const alreadyLinked = blocks.find((b) => b.procurementShipmentItemId);
  if (alreadyLinked) {
    throw new AppError(`Block ${alreadyLinked.block_number} is already on a purchase order.`, 409, "CONFLICT");
  }
  const noShortage = blocks.find((b) => b.shortageQuantity <= 0);
  if (noShortage) {
    throw new AppError(`Block ${noShortage.block_number} has no shortage to order.`, 400, "VALIDATION");
  }
  const distinctProducts = new Set(blocks.map((b) => b.productId));
  if (distinctProducts.size > 1) {
    throw new AppError(
      "A purchase order covers one product at a time. Please group blocks for the same product.",
      400,
      "VALIDATION"
    );
  }

  const productId = blocks[0].productId;
  const totalShortage = blocks.reduce((sum, b) => sum + b.shortageQuantity, 0);

  const shipmentNumber = await nextPurchaseOrderNumber();
  const targetWarehouseId = warehouseId || blocks[0].inventory?.warehouseId || undefined;

  const shipment = await createShipment({
    shipmentNumber,
    supplier,
    purchaseReference,
    warehouseId: targetWarehouseId,
    expectedDate,
    remarks,
    createdById: performedById,
    items: [{ productId, expectedQuantity: totalShortage }],
  });

  const shipmentItem = shipment.items[0];

  await inventoryDb.stockBlock.updateMany({
    where: { id: { in: blockIds } },
    data: { procurementShipmentItemId: shipmentItem.id },
  });

  await recordProcurementAudit({
    action: "CREATE_PURCHASE_ORDER",
    shipmentId: shipment.id,
    userId: performedById,
    userName: performedBy,
    role,
    meta: {
      shipmentNumber,
      supplier,
      purchaseReference,
      totalShortage,
      blockIds,
      blockNumbers: blocks.map((b) => b.block_number),
    },
  });

  await notifyProcurementParties(blockIds, {
    type: "PROCUREMENT_ORDERED",
    title: "Purchase Order Raised",
    message: `Purchase order ${shipmentNumber} raised for ${totalShortage} boxes across ${blocks.length} block(s).`,
  });

  return shipment;
}

export async function advanceProcurementStatus({
  shipmentId,
  targetStatus,
  performedBy,
  performedById,
  role,
}: {
  shipmentId: string;
  targetStatus: "DISPATCHED" | "IN_TRANSIT" | "ARRIVED" | "CANCELLED";
  performedBy: string;
  performedById?: string | null;
  role: string;
}) {
  assertCanManageProcurement(role);

  const affectedBlockIds = (
    await inventoryDb.stockBlock.findMany({
      where: { procurementShipmentItem: { shipmentId } },
      select: { id: true },
    })
  ).map((b) => b.id);

  const updated = await advanceShipmentStatusRaw({ shipmentId, status: targetStatus });

  await recordProcurementAudit({
    action: "ADVANCE_PURCHASE_ORDER_STATUS",
    shipmentId,
    userId: performedById,
    userName: performedBy,
    role,
    meta: { targetStatus },
  });

  if (targetStatus === "DISPATCHED" || targetStatus === "ARRIVED") {
    const titles: Record<string, string> = {
      DISPATCHED: "Stock Dispatched by Supplier",
      ARRIVED: "Stock Arrived at Depot",
    };
    await notifyProcurementParties(affectedBlockIds, {
      type: `PROCUREMENT_${targetStatus}`,
      title: titles[targetStatus] || "Procurement Status Updated",
      message: `Purchase order ${updated.shipmentNumber} is now ${targetStatus.toLowerCase().replace(/_/g, " ")}.`,
    });
  }

  return updated;
}

export async function receiveProcurement({
  shipmentId,
  receivedItems,
  performedBy,
  performedById,
  role,
}: {
  shipmentId: string;
  receivedItems: Array<{ shipmentItemId: string; receivedQuantity: number; damagedQuantity: number }>;
  performedBy: string;
  performedById?: string | null;
  role: string;
}) {
  assertCanManageProcurement(role);
  if (!receivedItems || receivedItems.length === 0) {
    throw new AppError("Record at least one received line.", 400, "VALIDATION");
  }

  const affectedBlockIds = (
    await inventoryDb.stockBlock.findMany({
      where: { procurementShipmentItemId: { in: receivedItems.map((i) => i.shipmentItemId) } },
      select: { id: true },
    })
  ).map((b) => b.id);

  const updated = await receiveShipmentStock({ shipmentId, receivedItems, performedBy });

  await recordProcurementAudit({
    action: "RECEIVE_PURCHASE_ORDER",
    shipmentId,
    userId: performedById,
    userName: performedBy,
    role,
    meta: { status: updated.status, receivedItems },
  });

  await notifyProcurementParties(affectedBlockIds, {
    type: "PROCUREMENT_RECEIVED",
    title: "Procurement Received",
    message: `Purchase order ${updated.shipmentNumber} has been received at the depot.`,
  });

  return updated;
}

async function notifyProcurementParties(
  blockIds: string[],
  { type, title, message }: { type: string; title: string; message: string }
) {
  if (blockIds.length === 0) return;
  try {
    const blocks = await inventoryDb.stockBlock.findMany({
      where: { id: { in: blockIds } },
      select: { id: true, block_number: true, createdById: true },
    });

    const [managers, creators] = await Promise.all([
      db.user.findMany({
        where: { status: "ACTIVE", role: { in: ["MANAGER", "SUPER_ADMIN"] } },
        select: { id: true },
      }),
      Promise.resolve(blocks.map((b) => b.createdById).filter((id): id is string => !!id)),
    ]);

    const userIds = Array.from(new Set([...managers.map((m) => m.id), ...creators]));
    if (userIds.length === 0) return;

    await sendNotificationsToUsers({
      userIds,
      type,
      title,
      message,
      data: { blockIds, blockNumbers: blocks.map((b) => b.block_number) },
    });
  } catch (err) {
    console.error("[PROCUREMENT NOTIFY] failed:", err);
  }
}
