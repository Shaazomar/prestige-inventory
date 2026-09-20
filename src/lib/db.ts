import { inventoryDb } from "./db/inventory";
import { websiteDb } from "./db/website";

export { inventoryDb as db, inventoryDb, websiteDb };

export async function readWithRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt === attempts) break;
      await new Promise((resolve) => setTimeout(resolve, attempt * 250));
    }
  }

  throw lastError;
}

export const STOCK_TX_OPTIONS = { timeout: 30_000, maxWait: 25_000 } as const;
