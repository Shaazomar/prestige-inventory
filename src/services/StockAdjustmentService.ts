import { db } from "@/lib/db";
import { inventoryDb, INVENTORY_TX_OPTIONS } from "@/lib/inventory-db";
import { AppError } from "@/lib/permissions";
import { invalidateCache } from "@/lib/redis";

/**
 * Manual correction of physical stock.
 *
 * Runs inside Inventory DB transaction with row-level lock.
 * Physical stock is authoritative; available is derived from it.
 */
export async function adjustStock({
  productId,
  adjustmentQuantity,
  reason,
  performedBy,
  performedById,
  role,
}: {
  productId: string;
  adjustmentQuantity: number;
  reason: string;
  performedBy: string;
  performedById?: string | null;
  role?: string | null;
}) {
  const result = await inventoryDb.$transaction(
    async (tx) => {
      const rows = await tx.$queryRaw<
        Array<{
          id: string;
          totalStock: number;
          blockedStock: number;
          allocatedStock: number;
          damagedStock: number;
          transitStock: number;
          reorderLevel: number;
          warehouseId: string | null;
        }>
      >`SELECT id, "totalStock", "blockedStock", "allocatedStock", "damagedStock",
               "transitStock", "reorderLevel", "warehouseId"
          FROM "Inventory"
         WHERE "productId" = ${productId}
         FOR UPDATE`;

      let inventory = rows[0];

      if (!inventory) {
        const warehouse = await tx.warehouse.findFirst({ select: { id: true } });
        const created = await tx.inventory.create({
          data: { productId, warehouseId: warehouse?.id, availableStock: 0, totalStock: 0 },
        });
        inventory = {
          id: created.id,
          totalStock: created.totalStock,
          blockedStock: created.blockedStock,
          allocatedStock: created.allocatedStock,
          damagedStock: created.damagedStock,
          transitStock: created.transitStock,
          reorderLevel: created.reorderLevel,
          warehouseId: created.warehouseId,
        };
      }

      const previousTotal = inventory.totalStock;
      const newTotal = previousTotal + adjustmentQuantity;

      if (newTotal < 0) {
        throw new AppError(
          `That adjustment would take physical stock below zero (${previousTotal} → ${newTotal}).`,
          400,
          "NEGATIVE_STOCK"
        );
      }

      const committed = inventory.blockedStock + inventory.allocatedStock + inventory.damagedStock;
      if (newTotal < committed) {
        throw new AppError(
          `Cannot reduce physical stock to ${newTotal}: ${committed} boxes are already blocked, allocated or damaged.`,
          409,
          "COMMITTED_STOCK"
        );
      }

      const newAvailable = Math.max(0, newTotal - committed);
      const newStatus =
        newAvailable <= 0
          ? inventory.transitStock > 0
            ? "INCOMING"
            : newTotal <= 0
              ? "OUT_OF_STOCK"
              : "BLOCKED"
          : inventory.reorderLevel > 0 && newAvailable <= inventory.reorderLevel
            ? "LOW_STOCK"
            : "AVAILABLE";

      const updatedInventory = await tx.inventory.update({
        where: { id: inventory.id },
        data: { totalStock: newTotal, availableStock: newAvailable, stockStatus: newStatus },
      });

      const movement = await tx.inventoryMovement.create({
        data: {
          inventoryId: inventory.id,
          productId,
          warehouseId: inventory.warehouseId,
          movementType: "ADJUSTMENT",
          quantity: adjustmentQuantity,
          previousQuantity: previousTotal,
          newQuantity: newTotal,
          referenceType: "ADJUSTMENT",
          reason,
          performedBy,
        },
      });

      return { updatedInventory, movement };
    },
    INVENTORY_TX_OPTIONS
  );

  await db.auditLog.create({
    data: {
      action: "STOCK_ADJUSTMENT",
      entity: "Inventory",
      entityId: result.updatedInventory.id,
      userId: performedById || null,
      roleAtTime: role || null,
      oldValue: { totalStock: result.movement.previousQuantity },
      newValue: { totalStock: result.movement.newQuantity },
      meta: { performedBy, reason, productId, adjustmentQuantity },
    },
  });

  await Promise.all([invalidateCache("inventory:*"), invalidateCache("dashboard:*")]);
  return result;
}
