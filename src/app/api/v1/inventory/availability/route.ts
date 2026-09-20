import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { inventoryDb } from "@/lib/inventory-db";

export const dynamic = "force-dynamic";

/**
 * Server-Side Inventory API: Check product stock availability
 * front-end or external integrations request stock from here without accessing Inventory DB credentials.
 */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const productId = searchParams.get("productId");
    const sku = searchParams.get("sku");

    if (!productId && !sku) {
      return NextResponse.json(
        { success: false, error: "productId or sku is required." },
        { status: 400 }
      );
    }

    let resolvedProductId = productId;
    let productInfo: { id: string; name: string; sku: string | null; productCode: string | null } | null = null;

    if (productId) {
      productInfo = await db.product.findUnique({
        where: { id: productId },
        select: { id: true, name: true, sku: true, productCode: true },
      });
    } else if (sku) {
      productInfo = await db.product.findFirst({
        where: { OR: [{ sku }, { productCode: sku }], deletedAt: null },
        select: { id: true, name: true, sku: true, productCode: true },
      });
      if (productInfo) {
        resolvedProductId = productInfo.id;
      }
    }

    if (!productInfo || !resolvedProductId) {
      return NextResponse.json(
        { success: false, error: "Product not found." },
        { status: 404 }
      );
    }

    const inventory = await inventoryDb.inventory.findFirst({
      where: { productId: resolvedProductId },
      include: {
        warehouse: { select: { id: true, name: true, code: true } },
      },
    });

    return NextResponse.json({
      success: true,
      data: {
        productId: productInfo.id,
        name: productInfo.name,
        sku: productInfo.sku || productInfo.productCode,
        totalStock: inventory?.totalStock ?? 0,
        availableStock: inventory?.availableStock ?? 0,
        blockedStock: inventory?.blockedStock ?? 0,
        allocatedStock: inventory?.allocatedStock ?? 0,
        transitStock: inventory?.transitStock ?? 0,
        damagedStock: inventory?.damagedStock ?? 0,
        stockStatus: inventory?.stockStatus ?? "OUT_OF_STOCK",
        warehouse: inventory?.warehouse ?? null,
      },
    });
  } catch (error: any) {
    console.error("[INVENTORY AVAILABILITY API ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "Failed to retrieve stock availability." },
      { status: 500 }
    );
  }
}
