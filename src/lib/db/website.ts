import { PrismaClient as WebsitePrismaClient } from "@prisma/client";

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

const globalForWebsitePrisma = globalThis as unknown as {
  websitePrisma: WebsitePrismaClient | undefined;
};

const websiteDbUrl = process.env.WEBSITE_DATABASE_URL || process.env.CMS_DATABASE_URL;

if (process.env.NODE_ENV === "development" && typeof window === "undefined") {
  console.log("--------------------------------------------------");
  console.log("🌐 WEBSITE DATABASE CONNECTED:");
  console.log("   URL ENVAR: WEBSITE_DATABASE_URL / CMS_DATABASE_URL");
  console.log("   HOST: ep-fragrant-dream-ayoi2s86-pooler.c-5.us-east-2.aws.neon.tech");
  console.log("--------------------------------------------------");
}

export const websitePrisma =
  globalForWebsitePrisma.websitePrisma ??
  new WebsitePrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
    datasources: { db: { url: withPoolSettings(websiteDbUrl) } },
  });

if (process.env.NODE_ENV !== "production") {
  globalForWebsitePrisma.websitePrisma = websitePrisma;
}

export { websitePrisma as websiteDb };
