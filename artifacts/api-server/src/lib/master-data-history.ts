import { and, desc, eq, inArray, or } from "drizzle-orm";
import {
  branchesTable,
  db,
  locationsTable,
  partnersTable,
  provincesTable,
  washOrdersTable,
  washVisitsTable,
} from "@workspace/db";

export async function listMasterWashVisits(filters: {
  customerIds?: number[];
  vehicleIds?: number[];
  plateNumbers?: string[];
} = {}) {
  const conditions = [];
  if (filters.customerIds) {
    if (!filters.customerIds.length) return [];
    conditions.push(inArray(washVisitsTable.customerId, filters.customerIds));
  }
  if (filters.vehicleIds) {
    if (!filters.vehicleIds.length) return [];
    conditions.push(inArray(washVisitsTable.vehicleId, filters.vehicleIds));
  }
  if (filters.plateNumbers) {
    if (!filters.plateNumbers.length) return [];
    const plateFilter = inArray(washVisitsTable.plateNumber, filters.plateNumbers);
    if (filters.vehicleIds?.length) {
      conditions[conditions.length - 1] = or(conditions[conditions.length - 1], plateFilter)!;
    } else {
      conditions.push(plateFilter);
    }
  }
  return db.select({
    visit: washVisitsTable,
    branchName: branchesTable.name,
    locationId: locationsTable.id,
    locationName: locationsTable.locationName,
    partnerId: partnersTable.id,
    partnerName: partnersTable.partnerName,
    provinceId: provincesTable.id,
    provinceName: provincesTable.provinceName,
    order: washOrdersTable,
  })
    .from(washVisitsTable)
    .innerJoin(branchesTable, eq(washVisitsTable.branchId, branchesTable.id))
    .leftJoin(locationsTable, or(
      eq(locationsTable.id, washVisitsTable.locationId),
      eq(locationsTable.legacyBranchId, washVisitsTable.branchId),
    ))
    .leftJoin(partnersTable, eq(locationsTable.partnerId, partnersTable.id))
    .leftJoin(provincesTable, eq(locationsTable.provinceId, provincesTable.id))
    .leftJoin(washOrdersTable, eq(washOrdersTable.visitId, washVisitsTable.id))
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(washVisitsTable.arrivedAt));
}

export function summarizeMasterWashVisit(row: Awaited<ReturnType<typeof listMasterWashVisits>>[number]) {
  return {
    id: row.visit.id,
    publicId: row.visit.publicId,
    branchName: row.locationName || row.branchName,
    plateNumber: row.visit.plateNumber,
    vehicleType: row.visit.vehicleType,
    washMode: row.visit.washMode,
    status: row.visit.status,
    totalAmount: row.order ? Number(row.order.totalAmount) : 0,
    arrivedAt: row.visit.arrivedAt.toISOString(),
    exitedAt: row.visit.exitedAt?.toISOString() ?? null,
    orderId: row.order?.id ?? null,
    paymentMethod: row.order?.paymentMethod ?? null,
    paymentStatus: row.order?.paymentStatus ?? null,
    services: row.order?.services.map((service) => service.name) ?? [],
  };
}

export function summarizeMasterWashOrder(row: Awaited<ReturnType<typeof listMasterWashVisits>>[number]) {
  if (!row.order) return null;
  return {
    id: row.order.id,
    publicId: row.order.publicId,
    siteName: row.locationName || row.branchName,
    services: row.order.services.map((service) => service.name),
    totalAmount: Number(row.order.totalAmount),
    paymentMethod: row.order.paymentMethod,
    paymentStatus: row.order.paymentStatus,
    createdAt: row.order.createdAt.toISOString(),
  };
}

export function summarizeFavoriteSites(rows: Awaited<ReturnType<typeof listMasterWashVisits>>) {
  const sites = new Map<string, {
    locationId: string | null;
    name: string;
    partnerName: string | null;
    provinceName: string | null;
    visitCount: number;
    lastVisit: string;
  }>();
  for (const row of rows) {
    const key = row.locationId ?? `branch:${row.visit.branchId}`;
    const current = sites.get(key);
    if (current) {
      current.visitCount += 1;
      if (row.visit.arrivedAt.toISOString() > current.lastVisit) {
        current.lastVisit = row.visit.arrivedAt.toISOString();
      }
    } else {
      sites.set(key, {
        locationId: row.locationId,
        name: row.locationName || row.branchName,
        partnerName: row.partnerName,
        provinceName: row.provinceName,
        visitCount: 1,
        lastVisit: row.visit.arrivedAt.toISOString(),
      });
    }
  }
  return [...sites.values()].sort((a, b) =>
    b.visitCount - a.visitCount || b.lastVisit.localeCompare(a.lastVisit),
  );
}
