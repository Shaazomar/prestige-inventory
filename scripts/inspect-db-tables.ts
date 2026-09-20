import { PrismaClient as InventoryClient } from "@prisma/inventory-client";
import { PrismaClient as CmsClient } from "@prisma/client";

async function main() {
  console.log("--- INSPECTING INVENTORY DB (INVENTORY_DATABASE_URL / ep-floral-dawn) ---");
  const invDb = new InventoryClient({
    datasources: {
      db: {
        url: process.env.INVENTORY_DATABASE_URL || process.env.DATABASE_URL,
      },
    },
  });

  try {
    const invTables: Array<{ table_name: string }> = await invDb.$queryRaw`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' 
      ORDER BY table_name;
    `;
    console.log("Tables in INVENTORY DB:", invTables.map((t) => t.table_name));

    const hasProductTable = invTables.some((t) => t.table_name.toLowerCase() === "product" || t.table_name.toLowerCase() === "products");
    console.log("Does INVENTORY DB have a product table?", hasProductTable);

    if (hasProductTable) {
      const sampleProducts: any[] = await invDb.$queryRaw`SELECT * FROM "Product" LIMIT 5;`;
      console.log("Sample Products in INVENTORY DB:", sampleProducts);
    }
  } catch (e: any) {
    console.error("Error inspecting INVENTORY DB:", e.message);
  } finally {
    await invDb.$disconnect();
  }

  console.log("\n--- INSPECTING CMS/WEBSITE DB (CMS_DATABASE_URL / ep-fragrant-dream) ---");
  const cmsDb = new CmsClient({
    datasources: {
      db: {
        url: process.env.CMS_DATABASE_URL || process.env.WEBSITE_DATABASE_URL,
      },
    },
  });

  try {
    const cmsTables: Array<{ table_name: string }> = await cmsDb.$queryRaw`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' 
      ORDER BY table_name;
    `;
    console.log("Tables in CMS DB:", cmsTables.map((t) => t.table_name));

    const sampleCmsProducts: any[] = await cmsDb.$queryRaw`SELECT id, name, sku FROM "Product" LIMIT 5;`;
    console.log("Sample Products in CMS DB:", sampleCmsProducts);
  } catch (e: any) {
    console.error("Error inspecting CMS DB:", e.message);
  } finally {
    await cmsDb.$disconnect();
  }
}

main();
