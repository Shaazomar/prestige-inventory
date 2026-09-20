import { websiteDb } from "../src/lib/db/website";
import { inventoryDb } from "../src/lib/db/inventory";

async function runDatabaseIsolationTest() {
  console.log("===============================================================");
  console.log("🧪 STARTING FINAL DATABASE ISOLATION VERIFICATION TEST");
  console.log("===============================================================\n");

  const websiteSku = `TEST-WEB-SKU-${Date.now()}`;
  const websiteSlug = `test-web-product-${Date.now()}`;
  const websiteName = "Website Exclusive Premium Tile";

  const inventorySku = `TEST-INV-SKU-${Date.now()}`;
  const inventorySlug = `test-inv-product-${Date.now()}`;
  const inventoryName = "Inventory Exclusive Warehouse Stock Item";

  console.log("1. Creating unique test product in WEBSITE DB (ep-fragrant-dream)...");
  const webProduct = await websiteDb.product.create({
    data: {
      sku: websiteSku,
      slug: websiteSlug,
      name: websiteName,
      status: "ACTIVE",
    },
  });
  console.log(`   ✅ Created Website Product [ID: ${webProduct.id} | SKU: ${webProduct.sku}]`);

  console.log("\n2. Creating unique test product in INVENTORY DB (ep-floral-dawn)...");
  const invProduct = await inventoryDb.product.create({
    data: {
      sku: inventorySku,
      slug: inventorySlug,
      name: inventoryName,
      status: "ACTIVE",
    },
  });
  console.log(`   ✅ Created Inventory Product [ID: ${invProduct.id} | SKU: ${invProduct.sku}]`);

  console.log("\n3. VERIFYING WEBSITE DATABASE (websiteDb)...");
  const webFoundWebProduct = await websiteDb.product.findUnique({ where: { sku: websiteSku } });
  const webFoundInvProduct = await websiteDb.product.findUnique({ where: { sku: inventorySku } });

  console.log(`   - Website DB contains Website Product (${websiteSku})? ${!!webFoundWebProduct ? "YES ✅" : "NO ❌"}`);
  console.log(`   - Website DB contains Inventory Product (${inventorySku})? ${!!webFoundInvProduct ? "YES ❌ (LEAK DETECTED)" : "NO ✅ (ISOLATED)"}`);

  if (!webFoundWebProduct || webFoundInvProduct) {
    throw new Error("❌ Website database isolation check failed!");
  }

  console.log("\n4. VERIFYING INVENTORY DATABASE (inventoryDb)...");
  const invFoundInvProduct = await inventoryDb.product.findUnique({ where: { sku: inventorySku } });
  const invFoundWebProduct = await inventoryDb.product.findUnique({ where: { sku: websiteSku } });

  console.log(`   - Inventory DB contains Inventory Product (${inventorySku})? ${!!invFoundInvProduct ? "YES ✅" : "NO ❌"}`);
  console.log(`   - Inventory DB contains Website Product (${websiteSku})? ${!!invFoundWebProduct ? "YES ❌ (LEAK DETECTED)" : "NO ✅ (ISOLATED)"}`);

  if (!invFoundInvProduct || invFoundWebProduct) {
    throw new Error("❌ Inventory database isolation check failed!");
  }

  console.log("\n5. CLEANING UP TEST PRODUCTS...");
  await websiteDb.product.delete({ where: { id: webProduct.id } });
  await inventoryDb.product.delete({ where: { id: invProduct.id } });
  console.log("   ✅ Cleaned up test records from both databases.");

  console.log("\n===============================================================");
  console.log("🎉 VERIFICATION PASSED: PERFECT DATABASE & PRODUCT ISOLATION!");
  console.log("   WEBSITE DB ≠ INVENTORY DB");
  console.log("   WEBSITE PRODUCTS ≠ INVENTORY PRODUCTS");
  console.log("===============================================================");
}

runDatabaseIsolationTest()
  .catch((err) => {
    console.error("\n❌ ISOLATION TEST FAILED:", err);
    process.exit(1);
  })
  .finally(async () => {
    await websiteDb.$disconnect();
    await inventoryDb.$disconnect();
  });
