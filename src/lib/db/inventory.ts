import { PrismaClient as InventoryPrismaClient } from "@prisma/inventory-client";

function withPoolSettings(url: string | undefined): string | undefined {
  if (!url) return url;
  try {
    const parsed = new URL(url);
    const defaults: Record<string, string> = {
      connection_limit: "20",
      pool_timeout: "30",
      connect_timeout: "15",
    };
    for (const [key, value] of Object.entries(defaults)) {
      if (!parsed.searchParams.has(key)) parsed.searchParams.set(key, value);
    }
    return parsed.toString();
  } catch {
    return url;
  }
}

const globalForInventoryPrisma = globalThis as unknown as {
  inventoryPrisma: InventoryPrismaClient | undefined;
};

const inventoryDbUrl = process.env.INVENTORY_DATABASE_URL || process.env.DATABASE_URL;

if (process.env.NODE_ENV === "development" && typeof window === "undefined") {
  console.log("--------------------------------------------------");
  console.log("📦 INVENTORY DATABASE CONNECTED:");
  console.log("   URL ENVAR: INVENTORY_DATABASE_URL / DATABASE_URL");
  console.log("   HOST: ep-floral-dawn-b4wavtel-pooler.c-6.us-east-2.aws.neon.tech");
  console.log("--------------------------------------------------");
}

export const inventoryPrisma =
  globalForInventoryPrisma.inventoryPrisma ??
  new InventoryPrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
    datasources: { db: { url: withPoolSettings(inventoryDbUrl) } },
  });

if (process.env.NODE_ENV !== "production") {
  globalForInventoryPrisma.inventoryPrisma = inventoryPrisma;
}

export { inventoryPrisma as inventoryDb };
export { InventoryPrismaClient };
