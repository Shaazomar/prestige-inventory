import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { inventoryDb } from "@/lib/inventory-db";
import { getProductImageUrl } from "@/lib/s3";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const sku = searchParams.get("sku");
    const productId = searchParams.get("productId");

    const whereCondition: any = { deletedAt: null };
    if (productId) whereCondition.id = productId;
    if (sku) whereCondition.OR = [{ sku }, { productCode: sku }];

    const products = await db.product.findMany({
      where: whereCondition,
      select: {
        id: true,
        sku: true,
        productCode: true,
        name: true,
        size: true,
        brand: { select: { name: true } },
        image_key: true,
        lifestyleImage: true,
        textureImage: true,
      },
      take: 50,
    });

    const productIds = products.map((p) => p.id);
    const inventories = productIds.length > 0
      ? await inventoryDb.inventory.findMany({
          where: { productId: { in: productIds } },
          select: {
            productId: true,
            availableStock: true,
            transitStock: true,
            stockStatus: true,
          },
        })
      : [];

    const inventoryMap = new Map(inventories.map((i) => [i.productId, i]));

    // Strictly sanitize output to public fields ONLY
    const publicInventoryList = products.map((p) => {
      const inv = inventoryMap.get(p.id);
      return {
        product_id: p.id,
        sku: p.sku || p.productCode,
        tile_name: p.name,
        size: p.size || null,
        brand: p.brand?.name || null,
        stock_available: inv?.availableStock ?? 0,
        status: inv?.stockStatus ?? "OUT_OF_STOCK",
        product_image: getProductImageUrl(p) || "",
      };
    });

    return NextResponse.json({
      success: true,
      data: publicInventoryList,
    });
  } catch (error: any) {
    console.error("[PUBLIC INVENTORY API ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "Failed to retrieve public inventory data." },
      { status: 500 }
    );
  }
}
