import { PrismaClient } from "@prisma/client";

function withPoolSettings(url: string | undefined): string | undefined {
  if (!url) return url;
  try {
    const parsed = new URL(url);
    parsed.searchParams.set("connection_limit", "5");
    parsed.searchParams.set("pool_timeout", "60");
    parsed.searchParams.set("connect_timeout", "30");
    return parsed.toString();
  } catch {
    return url;
  }
}

async function inspect() {
  console.log("Main DB host:", process.env.DATABASE_URL?.split("@")[1]);
  console.log("New DB host:", process.env.NEW_DB?.split("@")[1]);

  const mainDb = new PrismaClient({
    datasources: { db: { url: withPoolSettings(process.env.DATABASE_URL) } },
  });

  try {
    const userCount = await mainDb.user.count();
    const productCount = await mainDb.product.count();
    const categoryCount = await mainDb.category.count();
    const brandCount = await mainDb.brand.count();
    const inventoryCount = await mainDb.inventory.count();
    const stockBlockCount = await mainDb.stockBlock.count();

    console.log("Main DB counts:", {
      userCount,
      productCount,
      categoryCount,
      brandCount,
      inventoryCount,
      stockBlockCount,
    });
  } catch (err: any) {
    console.error("Error querying main DB:", err.message);
  } finally {
    await mainDb.$disconnect();
  }

  const newDb = new PrismaClient({
    datasources: { db: { url: withPoolSettings(process.env.NEW_DB) } },
  });

  try {
    const tables = await newDb.$queryRawUnsafe(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' 
      ORDER BY table_name;
    `);
    console.log("New DB existing tables:", tables);
  } catch (err: any) {
    console.error("Error querying new DB:", err.message);
  } finally {
    await newDb.$disconnect();
  }
}

inspect();
