import { PrismaClient as InventoryPrismaClient } from "@prisma/inventory-client";

/**
 * Inventory Prisma client.
 *
 * Dedicated client connected strictly to the separate INVENTORY database.
 * Credentials and queries remain exclusively server-side.
 */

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

const inventoryDbUrl = process.env.INVENTORY_DATABASE_URL || process.env.NEW_DB;

export const inventoryDb =
  globalForInventoryPrisma.inventoryPrisma ??
  new InventoryPrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
    datasources: { db: { url: withPoolSettings(inventoryDbUrl) } },
  });

if (process.env.NODE_ENV !== "production") globalForInventoryPrisma.inventoryPrisma = inventoryDb;

export { InventoryPrismaClient };

/** Prisma error codes that mean the work never started and can be retried. */
const TRANSIENT_CODES = new Set([
  "P1001", // can't reach the database server
  "P1002", // database server timed out
  "P1017", // server has closed the connection
  "P2024", // timed out fetching a connection from the pool
]);

export function isInventoryTransient(err: any): boolean {
  if (TRANSIENT_CODES.has(err?.code)) return true;
  const message = String(err?.message ?? "");
  return /Server has closed the connection|Connection reset|ECONNRESET|Timed out fetching a new connection/i.test(
    message
  );
}

export async function readInventoryWithRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (!isInventoryTransient(err) || attempt === attempts) break;
      await new Promise((resolve) => setTimeout(resolve, attempt * 250));
    }
  }

  throw lastError;
}

export const INVENTORY_TX_OPTIONS = { timeout: 30_000, maxWait: 25_000 } as const;
