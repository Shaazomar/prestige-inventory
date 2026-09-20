import { db } from "../src/lib/db";
import { inventoryDb } from "../src/lib/inventory-db";

async function migrate() {
  console.log("=================================================");
  console.log("STARTING INVENTORY DATA MIGRATION TO NEW DATABASE");
  console.log("=================================================");

  try {
    // 1. Warehouses
    console.log("Migrating Warehouses...");
    const warehouses = await db.warehouse.findMany();
    console.log(`Found ${warehouses.length} warehouses in Main DB.`);
    for (const w of warehouses) {
      await inventoryDb.warehouse.upsert({
        where: { id: w.id },
        update: {
          name: w.name,
          code: w.code,
          location: w.location,
          address: w.address,
          status: w.status,
          createdAt: w.createdAt,
          updatedAt: w.updatedAt,
        },
        create: {
          id: w.id,
          name: w.name,
          code: w.code,
          location: w.location,
          address: w.address,
          status: w.status,
          createdAt: w.createdAt,
          updatedAt: w.updatedAt,
        },
      });
    }
    console.log(`✓ Warehouses migrated: ${warehouses.length}`);

    // 2. Dealers & Sequences
    console.log("Migrating DealerSequences & Dealers...");
    const dealerSequences = await db.dealerSequence.findMany();
    for (const ds of dealerSequences) {
      await inventoryDb.dealerSequence.upsert({
        where: { id: ds.id },
        update: {
          year: ds.year,
          dealerCode: ds.dealerCode,
          lastNumber: ds.lastNumber,
          updatedAt: ds.updatedAt,
        },
        create: {
          id: ds.id,
          year: ds.year,
          dealerCode: ds.dealerCode,
          lastNumber: ds.lastNumber,
          updatedAt: ds.updatedAt,
        },
      });
    }

    const dealers = await db.dealer.findMany();
    console.log(`Found ${dealers.length} dealers in Main DB.`);
    for (const d of dealers) {
      await inventoryDb.dealer.upsert({
        where: { id: d.id },
        update: {
          dealerId: d.dealerId,
          dealerCode: d.dealerCode,
          name: d.name,
          company: d.company,
          contact: d.contact,
          email: d.email,
          phone: d.phone,
          address: d.address,
          status: d.status,
          showroomId: d.showroomId,
          createdById: d.createdById,
          createdAt: d.createdAt,
          updatedAt: d.updatedAt,
        },
        create: {
          id: d.id,
          dealerId: d.dealerId,
          dealerCode: d.dealerCode,
          name: d.name,
          company: d.company,
          contact: d.contact,
          email: d.email,
          phone: d.phone,
          address: d.address,
          status: d.status,
          showroomId: d.showroomId,
          createdById: d.createdById,
          createdAt: d.createdAt,
          updatedAt: d.updatedAt,
        },
      });
    }
    console.log(`✓ Dealers migrated: ${dealers.length}`);

    // 3. Inventory Import Batches & Review Queues
    console.log("Migrating InventoryImportBatches & ReviewQueues...");
    const batches = await db.inventoryImportBatch.findMany();
    for (const b of batches) {
      await inventoryDb.inventoryImportBatch.upsert({
        where: { id: b.id },
        update: {
          sourceFile: b.sourceFile,
          importDate: b.importDate,
          recordsProcessed: b.recordsProcessed,
          recordsImported: b.recordsImported,
          recordsMatched: b.recordsMatched,
          recordsUnmatched: b.recordsUnmatched,
          recordsNeedsReview: b.recordsNeedsReview,
          recordsRejected: b.recordsRejected,
          totalPhysicalStock: b.totalPhysicalStock,
          totalBlockedStock: b.totalBlockedStock,
          totalAvailableStock: b.totalAvailableStock,
          excludedDepletedRows: b.excludedDepletedRows,
          excludedInTransitRows: b.excludedInTransitRows,
          status: b.status,
          createdAt: b.createdAt,
          updatedAt: b.updatedAt,
        },
        create: {
          id: b.id,
          sourceFile: b.sourceFile,
          importDate: b.importDate,
          recordsProcessed: b.recordsProcessed,
          recordsImported: b.recordsImported,
          recordsMatched: b.recordsMatched,
          recordsUnmatched: b.recordsUnmatched,
          recordsNeedsReview: b.recordsNeedsReview,
          recordsRejected: b.recordsRejected,
          totalPhysicalStock: b.totalPhysicalStock,
          totalBlockedStock: b.totalBlockedStock,
          totalAvailableStock: b.totalAvailableStock,
          excludedDepletedRows: b.excludedDepletedRows,
          excludedInTransitRows: b.excludedInTransitRows,
          status: b.status,
          createdAt: b.createdAt,
          updatedAt: b.updatedAt,
        },
      });
    }

    const reviewQueues = await db.inventoryReviewQueue.findMany();
    for (const rq of reviewQueues) {
      await inventoryDb.inventoryReviewQueue.upsert({
        where: { id: rq.id },
        update: {
          importBatchId: rq.importBatchId,
          sourceSheet: rq.sourceSheet,
          sourceRow: rq.sourceRow,
          rawData: rq.rawData as any,
          detectedBrand: rq.detectedBrand,
          detectedSize: rq.detectedSize,
          detectedProductName: rq.detectedProductName,
          detectedProductNumber: rq.detectedProductNumber,
          matchCandidates: rq.matchCandidates as any,
          matchConfidence: rq.matchConfidence,
          reasonForReview: rq.reasonForReview,
          status: rq.status,
          resolvedProductId: rq.resolvedProductId,
          resolvedAt: rq.resolvedAt,
          resolvedBy: rq.resolvedBy,
          createdAt: rq.createdAt,
          updatedAt: rq.updatedAt,
        },
        create: {
          id: rq.id,
          importBatchId: rq.importBatchId,
          sourceSheet: rq.sourceSheet,
          sourceRow: rq.sourceRow,
          rawData: rq.rawData as any,
          detectedBrand: rq.detectedBrand,
          detectedSize: rq.detectedSize,
          detectedProductName: rq.detectedProductName,
          detectedProductNumber: rq.detectedProductNumber,
          matchCandidates: rq.matchCandidates as any,
          matchConfidence: rq.matchConfidence,
          reasonForReview: rq.reasonForReview,
          status: rq.status,
          resolvedProductId: rq.resolvedProductId,
          resolvedAt: rq.resolvedAt,
          resolvedBy: rq.resolvedBy,
          createdAt: rq.createdAt,
          updatedAt: rq.updatedAt,
        },
      });
    }

    // 4. Block Number Sequences
    const blockNumSeqs = await db.blockNumberSequence.findMany();
    for (const bns of blockNumSeqs) {
      await inventoryDb.blockNumberSequence.upsert({
        where: { year: bns.year },
        update: { lastValue: bns.lastValue, updatedAt: bns.updatedAt },
        create: { year: bns.year, lastValue: bns.lastValue, updatedAt: bns.updatedAt },
      });
    }

    // 5. Inventory Items
    console.log("Migrating Inventory records...");
    const inventories = await db.inventory.findMany();
    console.log(`Found ${inventories.length} Inventory rows in Main DB.`);
    for (const inv of inventories) {
      await inventoryDb.inventory.upsert({
        where: { productId: inv.productId },
        update: {
          id: inv.id,
          warehouseId: inv.warehouseId,
          totalStock: inv.totalStock,
          looseStock: inv.looseStock,
          availableStock: inv.availableStock,
          blockedStock: inv.blockedStock,
          allocatedStock: inv.allocatedStock,
          reservedStock: inv.reservedStock,
          damagedStock: inv.damagedStock,
          transitStock: inv.transitStock,
          minimumStock: inv.minimumStock,
          maximumStock: inv.maximumStock,
          reorderLevel: inv.reorderLevel,
          stockStatus: inv.stockStatus,
          deliveredStock: inv.deliveredStock,
          brand: inv.brand,
          productName: inv.productName,
          productNumber: inv.productNumber,
          size: inv.size,
          remarks: inv.remarks,
          sourceFile: inv.sourceFile,
          sourceSheet: inv.sourceSheet,
          sourceRow: inv.sourceRow,
          originalRawData: inv.originalRawData as any,
          needsReview: inv.needsReview,
          matchConfidence: inv.matchConfidence,
          importBatchId: inv.importBatchId,
          createdAt: inv.createdAt,
          updatedAt: inv.updatedAt,
        },
        create: {
          id: inv.id,
          productId: inv.productId,
          warehouseId: inv.warehouseId,
          totalStock: inv.totalStock,
          looseStock: inv.looseStock,
          availableStock: inv.availableStock,
          blockedStock: inv.blockedStock,
          allocatedStock: inv.allocatedStock,
          reservedStock: inv.reservedStock,
          damagedStock: inv.damagedStock,
          transitStock: inv.transitStock,
          minimumStock: inv.minimumStock,
          maximumStock: inv.maximumStock,
          reorderLevel: inv.reorderLevel,
          stockStatus: inv.stockStatus,
          deliveredStock: inv.deliveredStock,
          brand: inv.brand,
          productName: inv.productName,
          productNumber: inv.productNumber,
          size: inv.size,
          remarks: inv.remarks,
          sourceFile: inv.sourceFile,
          sourceSheet: inv.sourceSheet,
          sourceRow: inv.sourceRow,
          originalRawData: inv.originalRawData as any,
          needsReview: inv.needsReview,
          matchConfidence: inv.matchConfidence,
          importBatchId: inv.importBatchId,
          createdAt: inv.createdAt,
          updatedAt: inv.updatedAt,
        },
      });
    }
    console.log(`✓ Inventory items migrated: ${inventories.length}`);

    // 6. Shipments & Shipment Items
    console.log("Migrating Shipments & ShipmentItems...");
    const shipments = await db.shipment.findMany({ include: { items: true } });
    for (const s of shipments) {
      await inventoryDb.shipment.upsert({
        where: { id: s.id },
        update: {
          shipmentNumber: s.shipmentNumber,
          supplier: s.supplier,
          purchaseReference: s.purchaseReference,
          warehouseId: s.warehouseId,
          status: s.status,
          expectedDate: s.expectedDate,
          dispatchDate: s.dispatchDate,
          arrivalDate: s.arrivalDate,
          remarks: s.remarks,
          createdById: s.createdById,
          createdAt: s.createdAt,
          updatedAt: s.updatedAt,
        },
        create: {
          id: s.id,
          shipmentNumber: s.shipmentNumber,
          supplier: s.supplier,
          purchaseReference: s.purchaseReference,
          warehouseId: s.warehouseId,
          status: s.status,
          expectedDate: s.expectedDate,
          dispatchDate: s.dispatchDate,
          arrivalDate: s.arrivalDate,
          remarks: s.remarks,
          createdById: s.createdById,
          createdAt: s.createdAt,
          updatedAt: s.updatedAt,
        },
      });

      for (const item of s.items) {
        await inventoryDb.shipmentItem.upsert({
          where: { id: item.id },
          update: {
            shipmentId: item.shipmentId,
            productId: item.productId,
            expectedQuantity: item.expectedQuantity,
            receivedQuantity: item.receivedQuantity,
            damagedQuantity: item.damagedQuantity,
            shortQuantity: item.shortQuantity,
            status: item.status,
          },
          create: {
            id: item.id,
            shipmentId: item.shipmentId,
            productId: item.productId,
            expectedQuantity: item.expectedQuantity,
            receivedQuantity: item.receivedQuantity,
            damagedQuantity: item.damagedQuantity,
            shortQuantity: item.shortQuantity,
            status: item.status,
          },
        });
      }
    }
    console.log(`✓ Shipments migrated: ${shipments.length}`);

    // 7. Block Orders
    console.log("Migrating Block Orders...");
    const blockOrders = await db.blockOrder.findMany();
    for (const bo of blockOrders) {
      await inventoryDb.blockOrder.upsert({
        where: { id: bo.id },
        update: {
          orderNumber: bo.orderNumber,
          dealerId: bo.dealerId,
          showroomId: bo.showroomId,
          warehouseId: bo.warehouseId,
          requestedBy: bo.requestedBy,
          createdById: bo.createdById,
          createdRole: bo.createdRole,
          approvalRoute: bo.approvalRoute,
          remarks: bo.remarks,
          createdAt: bo.createdAt,
          expiresAt: bo.expiresAt,
        },
        create: {
          id: bo.id,
          orderNumber: bo.orderNumber,
          dealerId: bo.dealerId,
          showroomId: bo.showroomId,
          warehouseId: bo.warehouseId,
          requestedBy: bo.requestedBy,
          createdById: bo.createdById,
          createdRole: bo.createdRole,
          approvalRoute: bo.approvalRoute,
          remarks: bo.remarks,
          createdAt: bo.createdAt,
          expiresAt: bo.expiresAt,
        },
      });
    }

    // 8. Stock Blocks
    console.log("Migrating Stock Blocks...");
    const stockBlocks = await db.stockBlock.findMany();
    console.log(`Found ${stockBlocks.length} stock blocks in Main DB.`);
    for (const sb of stockBlocks) {
      await inventoryDb.stockBlock.upsert({
        where: { id: sb.id },
        update: {
          block_number: sb.block_number,
          block_type: sb.block_type,
          productId: sb.productId,
          inventoryId: sb.inventoryId,
          blockOrderId: sb.blockOrderId,
          warehouseId: sb.warehouseId,
          dealerId: sb.dealerId,
          showroomId: sb.showroomId,
          quantity: sb.quantity,
          shippedQuantity: sb.shippedQuantity,
          deliveredQuantity: sb.deliveredQuantity,
          shortageQuantity: sb.shortageQuantity,
          procurementShipmentItemId: sb.procurementShipmentItemId,
          requestedBy: sb.requestedBy,
          createdById: sb.createdById,
          createdRole: sb.createdRole,
          approvedBy: sb.approvedBy,
          inchargeApprovedBy: sb.inchargeApprovedBy,
          inchargeApprovedAt: sb.inchargeApprovedAt,
          managerApprovedBy: sb.managerApprovedBy,
          managerApprovedAt: sb.managerApprovedAt,
          blocked_by: sb.blocked_by as any,
          status: sb.status,
          remarks: sb.remarks,
          approvalRoute: sb.approvalRoute,
          createdAt: sb.createdAt,
          approvedAt: sb.approvedAt,
          readyToShipAt: sb.readyToShipAt,
          shippedAt: sb.shippedAt,
          expiresAt: sb.expiresAt,
          confirmedAt: sb.confirmedAt,
          releasedAt: sb.releasedAt,
          cancelledAt: sb.cancelledAt,
          deliveredAt: sb.deliveredAt,
          vehicleNumber: sb.vehicleNumber,
          driverName: sb.driverName,
          driverPhone: sb.driverPhone,
          transporter: sb.transporter,
          expectedDeliveryAt: sb.expectedDeliveryAt,
          shippedBy: sb.shippedBy,
        },
        create: {
          id: sb.id,
          block_number: sb.block_number,
          block_type: sb.block_type,
          productId: sb.productId,
          inventoryId: sb.inventoryId,
          blockOrderId: sb.blockOrderId,
          warehouseId: sb.warehouseId,
          dealerId: sb.dealerId,
          showroomId: sb.showroomId,
          quantity: sb.quantity,
          shippedQuantity: sb.shippedQuantity,
          deliveredQuantity: sb.deliveredQuantity,
          shortageQuantity: sb.shortageQuantity,
          procurementShipmentItemId: sb.procurementShipmentItemId,
          requestedBy: sb.requestedBy,
          createdById: sb.createdById,
          createdRole: sb.createdRole,
          approvedBy: sb.approvedBy,
          inchargeApprovedBy: sb.inchargeApprovedBy,
          inchargeApprovedAt: sb.inchargeApprovedAt,
          managerApprovedBy: sb.managerApprovedBy,
          managerApprovedAt: sb.managerApprovedAt,
          blocked_by: sb.blocked_by as any,
          status: sb.status,
          remarks: sb.remarks,
          approvalRoute: sb.approvalRoute,
          createdAt: sb.createdAt,
          approvedAt: sb.approvedAt,
          readyToShipAt: sb.readyToShipAt,
          shippedAt: sb.shippedAt,
          expiresAt: sb.expiresAt,
          confirmedAt: sb.confirmedAt,
          releasedAt: sb.releasedAt,
          cancelledAt: sb.cancelledAt,
          deliveredAt: sb.deliveredAt,
          vehicleNumber: sb.vehicleNumber,
          driverName: sb.driverName,
          driverPhone: sb.driverPhone,
          transporter: sb.transporter,
          expectedDeliveryAt: sb.expectedDeliveryAt,
          shippedBy: sb.shippedBy,
        },
      });
    }
    console.log(`✓ Stock Blocks migrated: ${stockBlocks.length}`);

    // 9. Inventory Movements
    console.log("Migrating Inventory Movements...");
    const movements = await db.inventoryMovement.findMany();
    for (const m of movements) {
      await inventoryDb.inventoryMovement.upsert({
        where: { id: m.id },
        update: {
          inventoryId: m.inventoryId,
          productId: m.productId,
          warehouseId: m.warehouseId,
          movementType: m.movementType,
          quantity: m.quantity,
          previousQuantity: m.previousQuantity,
          newQuantity: m.newQuantity,
          referenceType: m.referenceType,
          referenceId: m.referenceId,
          reason: m.reason,
          performedBy: m.performedBy,
          createdAt: m.createdAt,
        },
        create: {
          id: m.id,
          inventoryId: m.inventoryId,
          productId: m.productId,
          warehouseId: m.warehouseId,
          movementType: m.movementType,
          quantity: m.quantity,
          previousQuantity: m.previousQuantity,
          newQuantity: m.newQuantity,
          referenceType: m.referenceType,
          referenceId: m.referenceId,
          reason: m.reason,
          performedBy: m.performedBy,
          createdAt: m.createdAt,
        },
      });
    }
    console.log(`✓ Inventory movements migrated: ${movements.length}`);

    // 10. Stock Bookings
    console.log("Migrating Stock Bookings...");
    const bookings = await db.stockBooking.findMany({ include: { items: true } });
    for (const b of bookings) {
      await inventoryDb.stockBooking.upsert({
        where: { id: b.id },
        update: {
          bookingNumber: b.bookingNumber,
          dealerId: b.dealerId,
          warehouseId: b.warehouseId,
          status: b.status,
          requestedBy: b.requestedBy,
          requestedAt: b.requestedAt,
          expiresAt: b.expiresAt,
          approvedBy: b.approvedBy,
          approvedAt: b.approvedAt,
          confirmedAt: b.confirmedAt,
          cancelledAt: b.cancelledAt,
          releasedAt: b.releasedAt,
          notes: b.notes,
          priority: b.priority,
          createdAt: b.createdAt,
          updatedAt: b.updatedAt,
          extensionRequested: b.extensionRequested,
          extensionHours: b.extensionHours,
          extensionReason: b.extensionReason,
        },
        create: {
          id: b.id,
          bookingNumber: b.bookingNumber,
          dealerId: b.dealerId,
          warehouseId: b.warehouseId,
          status: b.status,
          requestedBy: b.requestedBy,
          requestedAt: b.requestedAt,
          expiresAt: b.expiresAt,
          approvedBy: b.approvedBy,
          approvedAt: b.approvedAt,
          confirmedAt: b.confirmedAt,
          cancelledAt: b.cancelledAt,
          releasedAt: b.releasedAt,
          notes: b.notes,
          priority: b.priority,
          createdAt: b.createdAt,
          updatedAt: b.updatedAt,
          extensionRequested: b.extensionRequested,
          extensionHours: b.extensionHours,
          extensionReason: b.extensionReason,
        },
      });

      for (const item of b.items) {
        await inventoryDb.stockBookingItem.upsert({
          where: { id: item.id },
          update: {
            bookingId: item.bookingId,
            productId: item.productId,
            requestedQuantity: item.requestedQuantity,
            approvedQuantity: item.approvedQuantity,
            reservedQuantity: item.reservedQuantity,
            allocatedQuantity: item.allocatedQuantity,
            fulfilledQuantity: item.fulfilledQuantity,
            cancelledQuantity: item.cancelledQuantity,
            unit: item.unit,
            remarks: item.remarks,
          },
          create: {
            id: item.id,
            bookingId: item.bookingId,
            productId: item.productId,
            requestedQuantity: item.requestedQuantity,
            approvedQuantity: item.approvedQuantity,
            reservedQuantity: item.reservedQuantity,
            allocatedQuantity: item.allocatedQuantity,
            fulfilledQuantity: item.fulfilledQuantity,
            cancelledQuantity: item.cancelledQuantity,
            unit: item.unit,
            remarks: item.remarks,
          },
        });
      }
    }
    console.log(`✓ Stock bookings migrated: ${bookings.length}`);

    console.log("=================================================");
    console.log("MIGRATION COMPLETED SUCCESSFULLY!");
    console.log("=================================================");

    const [destInvCount, destBlockCount, destWhCount, destDealerCount] = await Promise.all([
      inventoryDb.inventory.count(),
      inventoryDb.stockBlock.count(),
      inventoryDb.warehouse.count(),
      inventoryDb.dealer.count(),
    ]);

    console.log("Destination Inventory DB Counts:", {
      inventory: destInvCount,
      stockBlocks: destBlockCount,
      warehouses: destWhCount,
      dealers: destDealerCount,
    });
  } catch (error: any) {
    console.error("MIGRATION ERROR:", error);
  } finally {
    await db.$disconnect();
    await inventoryDb.$disconnect();
  }
}

migrate();
