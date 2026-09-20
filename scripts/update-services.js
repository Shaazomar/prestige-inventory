const fs = require('fs');

// 1. StockBlockService.ts
let stockBlockCode = fs.readFileSync('src/services/StockBlockService.ts', 'utf8');
stockBlockCode = stockBlockCode.replace(
  'import { db, STOCK_TX_OPTIONS } from "@/lib/db";',
  'import { db } from "@/lib/db";\nimport { inventoryDb, INVENTORY_TX_OPTIONS } from "@/lib/inventory-db";'
);
stockBlockCode = stockBlockCode.replace(/STOCK_TX_OPTIONS/g, 'INVENTORY_TX_OPTIONS');
stockBlockCode = stockBlockCode.replace(/db\.\$transaction\(/g, 'inventoryDb.$transaction(');
stockBlockCode = stockBlockCode.replace(/db\.dealer\./g, 'inventoryDb.dealer.');
stockBlockCode = stockBlockCode.replace(/db\.stockBlock\./g, 'inventoryDb.stockBlock.');
stockBlockCode = stockBlockCode.replace(/db\.inventory\./g, 'inventoryDb.inventory.');

// Update recordBlockAudit to use db.auditLog
stockBlockCode = stockBlockCode.replace(
  `export async function recordBlockAudit(
  tx: any,`,
  `export async function recordBlockAudit(
  txOrNull: any,`
);
stockBlockCode = stockBlockCode.replace(
  `  await tx.auditLog.create({`,
  `  await db.auditLog.create({`
);

fs.writeFileSync('src/services/StockBlockService.ts', stockBlockCode, 'utf8');
console.log('Updated StockBlockService.ts');

// 2. BlockOrderService.ts
let blockOrderCode = fs.readFileSync('src/services/BlockOrderService.ts', 'utf8');
blockOrderCode = blockOrderCode.replace(
  'import { db, STOCK_TX_OPTIONS } from "@/lib/db";',
  'import { db } from "@/lib/db";\nimport { inventoryDb, INVENTORY_TX_OPTIONS } from "@/lib/inventory-db";'
);
blockOrderCode = blockOrderCode.replace(/STOCK_TX_OPTIONS/g, 'INVENTORY_TX_OPTIONS');
blockOrderCode = blockOrderCode.replace(/db\.\$transaction\(/g, 'inventoryDb.$transaction(');
blockOrderCode = blockOrderCode.replace(/db\.dealer\./g, 'inventoryDb.dealer.');
blockOrderCode = blockOrderCode.replace(/db\.blockOrder\./g, 'inventoryDb.blockOrder.');
blockOrderCode = blockOrderCode.replace(/db\.stockBlock\./g, 'inventoryDb.stockBlock.');
fs.writeFileSync('src/services/BlockOrderService.ts', blockOrderCode, 'utf8');
console.log('Updated BlockOrderService.ts');

// 3. ShipmentService.ts
let shipmentCode = fs.readFileSync('src/services/ShipmentService.ts', 'utf8');
shipmentCode = shipmentCode.replace(
  'import { db, STOCK_TX_OPTIONS } from "@/lib/db";',
  'import { db } from "@/lib/db";\nimport { inventoryDb, INVENTORY_TX_OPTIONS } from "@/lib/inventory-db";'
);
shipmentCode = shipmentCode.replace(/STOCK_TX_OPTIONS/g, 'INVENTORY_TX_OPTIONS');
shipmentCode = shipmentCode.replace(/db\.\$transaction\(/g, 'inventoryDb.$transaction(');
shipmentCode = shipmentCode.replace(/db\.shipment\./g, 'inventoryDb.shipment.');
shipmentCode = shipmentCode.replace(/db\.shipmentItem\./g, 'inventoryDb.shipmentItem.');
shipmentCode = shipmentCode.replace(/db\.warehouse\./g, 'inventoryDb.warehouse.');
fs.writeFileSync('src/services/ShipmentService.ts', shipmentCode, 'utf8');
console.log('Updated ShipmentService.ts');

// 4. ProcurementService.ts
let procurementCode = fs.readFileSync('src/services/ProcurementService.ts', 'utf8');
procurementCode = procurementCode.replace(
  'import { db } from "@/lib/db";',
  'import { db } from "@/lib/db";\nimport { inventoryDb, INVENTORY_TX_OPTIONS } from "@/lib/inventory-db";'
);
procurementCode = procurementCode.replace(/db\.stockBlock\./g, 'inventoryDb.stockBlock.');
procurementCode = procurementCode.replace(/db\.shipment\./g, 'inventoryDb.shipment.');
procurementCode = procurementCode.replace(/db\.shipmentItem\./g, 'inventoryDb.shipmentItem.');
procurementCode = procurementCode.replace(/db\.inventory\./g, 'inventoryDb.inventory.');
procurementCode = procurementCode.replace(/db\.\$transaction\(/g, 'inventoryDb.$transaction(');
fs.writeFileSync('src/services/ProcurementService.ts', procurementCode, 'utf8');
console.log('Updated ProcurementService.ts');

// 5. BookingService.ts
let bookingCode = fs.readFileSync('src/services/BookingService.ts', 'utf8');
bookingCode = bookingCode.replace(
  'import { db, STOCK_TX_OPTIONS } from "../lib/db";',
  'import { db } from "../lib/db";\nimport { inventoryDb, INVENTORY_TX_OPTIONS } from "../lib/inventory-db";'
);
bookingCode = bookingCode.replace(/STOCK_TX_OPTIONS/g, 'INVENTORY_TX_OPTIONS');
bookingCode = bookingCode.replace(/db\.dealer\./g, 'inventoryDb.dealer.');
bookingCode = bookingCode.replace(/db\.stockBooking\./g, 'inventoryDb.stockBooking.');
bookingCode = bookingCode.replace(/db\.stockBookingItem\./g, 'inventoryDb.stockBookingItem.');
bookingCode = bookingCode.replace(/db\.inventory\./g, 'inventoryDb.inventory.');
bookingCode = bookingCode.replace(/db\.\$transaction\(/g, 'inventoryDb.$transaction(');
fs.writeFileSync('src/services/BookingService.ts', bookingCode, 'utf8');
console.log('Updated BookingService.ts');
