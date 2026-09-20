import { db } from "@/lib/db";
import { inventoryDb } from "@/lib/inventory-db";
import {
  ACTIVE_BLOCK_STATUSES,
  PENDING_BLOCK_STATUSES,
  isBlockStatus,
  isShowroomScoped,
  type Role,
} from "@/lib/permissions";
import { deriveProcurementStatus } from "@/lib/procurementStatus";

/**
 * Reads for the block list and approval queues.
 *
 * Everything the table needs — filtering, sorting, searching, paging and role
 * scoping — happens in the database.
 */

export interface BlockListFilters {
  /** Real status, or the aliases PENDING / ACTIVE / EXPIRING. */
  status?: string;
  search?: string;
  dealerId?: string;
  showroomId?: string;
  createdById?: string;
  /** ISO dates bounding StockBlock.createdAt. */
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
  sort?: string;
}

export interface BlockViewer {
  role: Role;
  userId?: string | null;
  showroomId?: string | null;
  warehouseId?: string | null;
}

const BLOCK_SORTS: Record<string, any> = {
  newest: { createdAt: "desc" },
  oldest: { createdAt: "asc" },
  expiry_asc: { expiresAt: "asc" },
  expiry_desc: { expiresAt: "desc" },
  quantity_desc: { quantity: "desc" },
  updated: { createdAt: "desc" },
};

export function blockScopeClause(viewer: BlockViewer): any {
  if (isShowroomScoped(viewer.role)) {
    return { showroomId: viewer.showroomId ?? "__none__" };
  }
  if (viewer.role === "MANAGER" && viewer.warehouseId) {
    return { OR: [{ warehouseId: viewer.warehouseId }, { warehouseId: null }] };
  }
  return {};
}

function statusClause(status?: string): any {
  if (!status) return {};

  if (status === "PENDING") {
    return { status: { in: [...PENDING_BLOCK_STATUSES] } };
  }
  if (status === "ACTIVE") {
    return { status: { in: [...ACTIVE_BLOCK_STATUSES] } };
  }
  if (status === "EXPIRING") {
    const next24h = new Date(Date.now() + 24 * 60 * 60 * 1000);
    return {
      status: { in: [...ACTIVE_BLOCK_STATUSES] },
      expiresAt: { lte: next24h, gte: new Date() },
    };
  }
  if (isBlockStatus(status)) return { status };

  return { status: "__unknown__" };
}

function searchClause(search?: string): any {
  const q = (search || "").trim();
  if (q.length < 2) return {};

  const terms = q.split(/[\s,+]+/).filter(Boolean).slice(0, 10);
  if (terms.length === 0) return {};

  const like = (t: string) => ({ contains: t, mode: "insensitive" as const });

  const termClauses = terms.map((t) => {
    const variants = new Set<string>();
    variants.add(t);

    const clean = t.replace(/[^a-zA-Z0-9]/g, "");
    if (clean && clean !== t) variants.add(clean);

    const hyphenated = t.replace(/^([a-zA-Z]+)(\d+)$/, "$1-$2");
    if (hyphenated !== t) variants.add(hyphenated);

    const termVariants = Array.from(variants);

    return {
      OR: termVariants.flatMap((v) => [
        { block_number: like(v) },
        { requestedBy: like(v) },
        { remarks: like(v) },
        { dealer: { is: { name: like(v) } } },
        { dealer: { is: { dealerId: like(v) } } },
        { dealer: { is: { company: like(v) } } },
      ]),
    };
  });

  return { AND: termClauses };
}

const BLOCK_LIST_SELECT = {
  id: true,
  block_number: true,
  block_type: true,
  status: true,
  quantity: true,
  shippedQuantity: true,
  deliveredQuantity: true,
  shortageQuantity: true,
  procurementShipmentItem: {
    select: { id: true, status: true, shipment: { select: { id: true, shipmentNumber: true, status: true } } },
  },
  blockOrderId: true,
  blockOrder: { select: { id: true, orderNumber: true } },
  requestedBy: true,
  createdById: true,
  createdRole: true,
  approvalRoute: true,
  remarks: true,
  blocked_by: true,
  createdAt: true,
  expiresAt: true,
  approvedAt: true,
  inchargeApprovedBy: true,
  inchargeApprovedAt: true,
  managerApprovedBy: true,
  managerApprovedAt: true,
  readyToShipAt: true,
  shippedAt: true,
  deliveredAt: true,
  cancelledAt: true,
  releasedAt: true,
  showroomId: true,
  productId: true,
  vehicleNumber: true,
  driverName: true,
  driverPhone: true,
  transporter: true,
  expectedDeliveryAt: true,
  shippedBy: true,
  dealer: { select: { id: true, dealerId: true, name: true, company: true } },
  warehouse: { select: { id: true, name: true, code: true } },
} as const;

export type BlockListItem = Awaited<ReturnType<typeof getBlockList>>["items"][number];

export async function getBlockList(
  filters: BlockListFilters,
  viewer: BlockViewer,
  opts?: { baseStatuses?: readonly string[] }
) {
  const limit = Math.min(Math.max(filters.limit || 20, 1), 100);
  const page = Math.max(filters.page || 1, 1);
  const skip = (page - 1) * limit;

  const and: any[] = [
    blockScopeClause(viewer),
    opts?.baseStatuses ? { status: { in: [...opts.baseStatuses] } } : {},
    statusClause(filters.status),
    searchClause(filters.search),
  ];

  if (filters.dealerId) and.push({ dealerId: filters.dealerId });
  if (filters.createdById) and.push({ createdById: filters.createdById });
  if (filters.showroomId && !isShowroomScoped(viewer.role)) {
    and.push({ showroomId: filters.showroomId });
  }

  const createdAt: any = {};
  if (filters.from) {
    const d = new Date(filters.from);
    if (!Number.isNaN(d.getTime())) createdAt.gte = d;
  }
  if (filters.to) {
    const d = new Date(filters.to);
    if (!Number.isNaN(d.getTime())) {
      d.setHours(23, 59, 59, 999);
      createdAt.lte = d;
    }
  }
  if (Object.keys(createdAt).length > 0) and.push({ createdAt });

  const where = { AND: and.filter((c) => Object.keys(c).length > 0) };

  const [rows, total, statusCounts] = await Promise.all([
    inventoryDb.stockBlock.findMany({
      where,
      select: BLOCK_LIST_SELECT,
      orderBy: BLOCK_SORTS[filters.sort || "newest"] ?? BLOCK_SORTS.newest,
      skip,
      take: limit,
    }),
    inventoryDb.stockBlock.count({ where }),
    inventoryDb.stockBlock.groupBy({
      by: ["status"],
      where: {
        AND: [
          blockScopeClause(viewer),
          opts?.baseStatuses ? { status: { in: [...opts.baseStatuses] } } : {},
          searchClause(filters.search),
        ].filter((c) => Object.keys(c).length > 0),
      },
      _count: { _all: true },
    }),
  ]);

  // Fetch product catalog info and showroom info for the fetched rows
  const productIds = Array.from(new Set(rows.map((r) => r.productId).filter(Boolean)));
  const showroomIds = Array.from(new Set(rows.map((r) => r.showroomId).filter(Boolean) as string[]));

  const [products, showrooms] = await Promise.all([
    productIds.length > 0
      ? db.product.findMany({
          where: { id: { in: productIds } },
          select: {
            id: true,
            name: true,
            sku: true,
            productCode: true,
            importKey: true,
            size: true,
            thumbnail_key: true,
            image_key: true,
            brand: { select: { name: true } },
          },
        })
      : [],
    showroomIds.length > 0
      ? db.showroom.findMany({
          where: { id: { in: showroomIds } },
          select: { id: true, name: true, city: true },
        })
      : [],
  ]);

  const productMap = new Map(products.map((p) => [p.id, p]));
  const showroomMap = new Map(showrooms.map((s) => [s.id, s]));

  const countFor = (statuses: readonly string[]) =>
    statusCounts.filter((r) => statuses.includes(r.status)).reduce((n, r) => n + r._count._all, 0);

  return {
    items: rows.map((r) => serialiseBlock(r, productMap.get(r.productId) ?? null, r.showroomId ? showroomMap.get(r.showroomId) ?? null : null)),
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    counts: {
      all: statusCounts.reduce((n, r) => n + r._count._all, 0),
      pending: countFor(PENDING_BLOCK_STATUSES),
      pendingIncharge: countFor(["PENDING_INCHARGE_APPROVAL"]),
      pendingManager: countFor(["PENDING_MANAGER_APPROVAL"]),
      readyToShip: countFor(["READY_TO_SHIP"]),
      shipped: countFor(["SHIPPED", "PARTIALLY_SHIPPED"]),
      delivered: countFor(["DELIVERED", "PARTIALLY_DELIVERED"]),
      cancelled: countFor(["CANCELLED"]),
      closed: countFor(["REJECTED", "CANCELLED", "EXPIRED", "RELEASED"]),
    },
  };
}

function lastActivityOf(b: any): string | null {
  const stamps = [
    b.deliveredAt,
    b.shippedAt,
    b.readyToShipAt,
    b.cancelledAt,
    b.releasedAt,
    b.managerApprovedAt,
    b.approvedAt,
    b.inchargeApprovedAt,
    b.createdAt,
  ].filter(Boolean) as Date[];

  if (stamps.length === 0) return null;
  return new Date(Math.max(...stamps.map((d) => d.getTime()))).toISOString();
}

function serialiseBlock(b: any, product: any = null, showroom: any = null) {
  return {
    id: b.id,
    blockNumber: b.block_number,
    blockType: b.block_type,
    status: b.status,
    quantity: b.quantity,
    shippedQuantity: b.shippedQuantity,
    deliveredQuantity: b.deliveredQuantity,
    shortageQuantity: b.shortageQuantity ?? 0,
    availableQuantity: Math.max(0, b.quantity - (b.shortageQuantity ?? 0)),
    procurementStatus: deriveProcurementStatus({
      shortageQuantity: b.shortageQuantity ?? 0,
      procurementShipmentItem: b.procurementShipmentItem
        ? { status: b.procurementShipmentItem.status, shipment: { status: b.procurementShipmentItem.shipment.status } }
        : null,
    }),
    procurementShipment: b.procurementShipmentItem?.shipment ?? null,
    blockOrder: b.blockOrder ?? null,
    requestedBy: b.requestedBy,
    createdById: b.createdById,
    createdRole: b.createdRole,
    approvalRoute: b.approvalRoute,
    remarks: b.remarks,
    blockedBy: b.blocked_by,
    showroomId: b.showroomId,
    createdAt: b.createdAt?.toISOString() ?? null,
    expiresAt: b.expiresAt?.toISOString() ?? null,
    approvedAt: b.approvedAt?.toISOString() ?? null,
    inchargeApprovedBy: b.inchargeApprovedBy,
    inchargeApprovedAt: b.inchargeApprovedAt?.toISOString() ?? null,
    managerApprovedBy: b.managerApprovedBy,
    managerApprovedAt: b.managerApprovedAt?.toISOString() ?? null,
    readyToShipAt: b.readyToShipAt?.toISOString() ?? null,
    shippedAt: b.shippedAt?.toISOString() ?? null,
    deliveredAt: b.deliveredAt?.toISOString() ?? null,
    cancelledAt: b.cancelledAt?.toISOString() ?? null,
    releasedAt: b.releasedAt?.toISOString() ?? null,
    lastActivityAt: lastActivityOf(b),
    vehicleNumber: b.vehicleNumber ?? null,
    driverName: b.driverName ?? null,
    driverPhone: b.driverPhone ?? null,
    transporter: b.transporter ?? null,
    expectedDeliveryAt: b.expectedDeliveryAt?.toISOString() ?? null,
    shippedBy: b.shippedBy ?? null,
    dealer: b.dealer ?? null,
    showroom: showroom ?? null,
    warehouse: b.warehouse ?? null,
    product: product
      ? {
          id: product.id,
          name: product.name,
          productNumber: product.sku || product.productCode || product.importKey || "—",
          size: product.size,
          brand: product.brand?.name ?? null,
          thumbnailKey: product.thumbnail_key || product.image_key || null,
        }
      : null,
  };
}

export async function getPendingApprovalCount(viewer: BlockViewer): Promise<number> {
  const scope = blockScopeClause(viewer);

  if (viewer.role === "SHOWROOM_INCHARGE") {
    return inventoryDb.stockBlock.count({
      where: {
        AND: [
          scope,
          { status: "PENDING_INCHARGE_APPROVAL" },
          viewer.userId ? { NOT: { createdById: viewer.userId } } : {},
        ].filter((c) => Object.keys(c).length > 0),
      },
    });
  }

  if (viewer.role === "MANAGER" || viewer.role === "SUPER_ADMIN") {
    return inventoryDb.stockBlock.count({
      where: { AND: [scope, { status: "PENDING_MANAGER_APPROVAL" }] },
    });
  }

  return 0;
}
