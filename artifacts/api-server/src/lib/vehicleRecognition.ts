import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { anprEventsTable, db, vehicleClassificationMappingsTable, vehicleClassificationResultsTable, vehicleTypesTable, washOrdersTable, washVisitsTable } from "@workspace/db";
import type { WashServicePricingRule } from "@workspace/db";
import { getSystemSetting } from "./systemSettings";

/**
 * The vehicle classification engine, kept apart from the plate reader. An engine only reports its own word and how
 * sure it is; the platform mapping turns that word into a vehicle type, and a person decides when it cannot.
 */
type Reader = Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db;
export type VehicleClassification = typeof vehicleClassificationResultsTable.$inferSelect;
/** A plate read and a classification this close together at one place belong to one vehicle. */
const SAME_VEHICLE_MS = 10_000;
export const IMAGE_PATH = /^\/objects\/uploads\/[0-9a-f-]{36}$/;

const labelKey = (label: string) => label.trim().toUpperCase().replace(/\s+/g, "_");

/** The platform's reading of an engine label. An engine that already speaks in platform type codes needs no mapping. */
async function interpret(reader: Reader, label: string, confidence: number) {
  const code = labelKey(label);
  const [mapping] = await reader.select({ type: vehicleClassificationMappingsTable.vehicleTypeCode }).from(vehicleClassificationMappingsTable)
    .innerJoin(vehicleTypesTable, and(eq(vehicleTypesTable.typeCode, vehicleClassificationMappingsTable.vehicleTypeCode), eq(vehicleTypesTable.status, "active")))
    .where(and(eq(vehicleClassificationMappingsTable.code, code), eq(vehicleClassificationMappingsTable.status, "active"))).limit(1);
  const [direct] = mapping ? [] : await reader.select({ type: vehicleTypesTable.typeCode }).from(vehicleTypesTable)
    .where(and(eq(vehicleTypesTable.typeCode, code), eq(vehicleTypesTable.status, "active"))).limit(1);
  const vehicleTypeCode = mapping?.type ?? direct?.type ?? null;
  const sure = confidence >= await getSystemSetting(reader, "classification.confirm_below_percent");
  return { vehicleTypeCode, status: !vehicleTypeCode ? "unmapped" as const : sure ? "recognized" as const : "needs_confirmation" as const };
}

export type ClassificationInput = {
  locationId: string; deviceId: number; externalEventId: string; engineCode: string; label: string; confidence: number; capturedAt: Date;
  bayId: string | null; laneCode: string | null; anprEventId?: string | null; anprExternalEventId?: string; imagePath?: string | null; simulated?: boolean;
};

const samePlace = (bayId: string | null, laneCode: string | null) => bayId
  ? { read: sql`${anprEventsTable.payload}->'input'->>'bayId' = ${bayId}`, result: eq(vehicleClassificationResultsTable.bayId, bayId) }
  : laneCode ? { read: sql`${anprEventsTable.payload}->'input'->>'laneCode' = ${laneCode}`, result: eq(vehicleClassificationResultsTable.laneCode, laneCode) } : null;

/** Records one result. Sending the same one again returns the first. */
export async function recordClassification(reader: Reader, input: ClassificationInput): Promise<VehicleClassification> {
  const own = and(eq(vehicleClassificationResultsTable.deviceId, input.deviceId), eq(vehicleClassificationResultsTable.externalEventId, input.externalEventId));
  const [known] = await reader.select().from(vehicleClassificationResultsTable).where(own).limit(1);
  if (known) return known;
  let anprEventId = input.anprEventId ?? null;
  const place = samePlace(input.bayId, input.laneCode), captured = input.capturedAt.toISOString();
  if (!anprEventId && (input.anprExternalEventId || place)) {
    const [read] = await reader.select({ id: anprEventsTable.id }).from(anprEventsTable)
      .leftJoin(vehicleClassificationResultsTable, eq(vehicleClassificationResultsTable.anprEventId, anprEventsTable.id))
      .where(and(eq(anprEventsTable.locationId, input.locationId), isNull(vehicleClassificationResultsTable.id),
        input.anprExternalEventId ? eq(anprEventsTable.externalEventId, `${input.deviceId}:${input.anprExternalEventId}`) : and(place!.read,
          sql`coalesce(${anprEventsTable.payload}->'input'->>'direction', 'entry') = 'entry'`, sql`abs(extract(epoch from ${anprEventsTable.capturedAt} - ${captured}::timestamptz)) * 1000 <= ${SAME_VEHICLE_MS}`)))
      .orderBy(sql`abs(extract(epoch from ${anprEventsTable.capturedAt} - ${captured}::timestamptz))`).limit(1);
    anprEventId = read?.id ?? null;
  }
  const confidence = Math.round(input.confidence);
  const [created] = await reader.insert(vehicleClassificationResultsTable).values({
    locationId: input.locationId, deviceId: input.deviceId, externalEventId: input.externalEventId, anprEventId, bayId: input.bayId, laneCode: input.laneCode, engineCode: input.engineCode,
    simulated: input.simulated ?? false, label: input.label.trim(), confidence, imagePath: input.imagePath ?? null, capturedAt: input.capturedAt, ...await interpret(reader, input.label, input.confidence),
  }).onConflictDoNothing().returning();
  if (created) return created;
  const [again] = await reader.select().from(vehicleClassificationResultsTable).where(own).limit(1);
  // Another result took this plate read a moment earlier: keep this one on its own.
  return again ?? recordClassification(reader, { ...input, anprEventId: null, anprExternalEventId: undefined, bayId: null, laneCode: null });
}

/** The engine may answer before the plate reader: give the new plate read the result that is waiting at the same place. */
export async function linkWaitingClassification(reader: Reader, event: { id: string; locationId: string; capturedAt: Date }, bayId: string | null, laneCode: string | null) {
  const place = samePlace(bayId, laneCode);
  if (!place) return;
  const captured = event.capturedAt.toISOString();
  const [waiting] = await reader.select({ id: vehicleClassificationResultsTable.id }).from(vehicleClassificationResultsTable)
    .where(and(eq(vehicleClassificationResultsTable.locationId, event.locationId), isNull(vehicleClassificationResultsTable.anprEventId), place.result,
      sql`abs(extract(epoch from ${vehicleClassificationResultsTable.capturedAt} - ${captured}::timestamptz)) * 1000 <= ${SAME_VEHICLE_MS}`))
    .orderBy(desc(vehicleClassificationResultsTable.capturedAt)).limit(1);
  if (waiting) await reader.update(vehicleClassificationResultsTable).set({ anprEventId: event.id })
    .where(and(eq(vehicleClassificationResultsTable.id, waiting.id), isNull(vehicleClassificationResultsTable.anprEventId)));
}

export async function activeVehicleType(reader: Reader, code: string) {
  const [type] = await reader.select({ code: vehicleTypesTable.typeCode, name: vehicleTypesTable.typeName, vehicleClass: vehicleTypesTable.operationalClass })
    .from(vehicleTypesTable).where(and(eq(vehicleTypesTable.typeCode, code), eq(vehicleTypesTable.status, "active"))).limit(1);
  return type ? { ...type, vehicleClass: type.vehicleClass as WashServicePricingRule["vehicleType"] } : null;
}

export async function vehicleTypesByCode(reader: Reader, codes: string[]) {
  if (!codes.length) return [];
  const rows = await reader.select({ code: vehicleTypesTable.typeCode, name: vehicleTypesTable.typeName, vehicleClass: vehicleTypesTable.operationalClass })
    .from(vehicleTypesTable).where(and(inArray(vehicleTypesTable.typeCode, [...new Set(codes)]), eq(vehicleTypesTable.status, "active"))).orderBy(vehicleTypesTable.sortOrder, vehicleTypesTable.typeCode);
  return rows.map((row) => ({ ...row, vehicleClass: row.vehicleClass as WashServicePricingRule["vehicleType"] }));
}

/** A person's answer. It never rewrites what the engine said, so the engine's accuracy stays measurable. */
export async function confirmClassification(reader: Reader, id: string, answer: { vehicleTypeCode: string; source: "customer" | "staff"; userId?: string | null; note?: string }) {
  const [row] = await reader.update(vehicleClassificationResultsTable).set({
    status: "confirmed", confirmedTypeCode: answer.vehicleTypeCode, confirmedSource: answer.source, confirmedBy: answer.userId ?? null, confirmedAt: new Date(), note: answer.note?.trim() ?? "",
  }).where(and(eq(vehicleClassificationResultsTable.id, id), isNull(vehicleClassificationResultsTable.confirmedTypeCode))).returning();
  return row ?? null;
}

/** A visit that has no order yet takes the type staff confirmed, so its services are priced for the right vehicle. */
export async function applyToOpenVisit(reader: Reader, anprEventId: string, type: { code: string; vehicleClass: string }) {
  const [visit] = await reader.select({ id: washVisitsTable.id }).from(washVisitsTable).leftJoin(washOrdersTable, eq(washOrdersTable.visitId, washVisitsTable.id))
    .where(and(eq(washVisitsTable.anprEventId, anprEventId), eq(washVisitsTable.status, "waiting"), isNull(washOrdersTable.id))).limit(1);
  if (visit) await reader.update(washVisitsTable).set({ vehicleTypeCode: type.code, vehicleType: type.vehicleClass }).where(eq(washVisitsTable.id, visit.id));
}

/** The type a person confirmed, else the one the engine was sure of. */
export const settledType = (row: VehicleClassification | null | undefined) => row ? row.confirmedTypeCode ?? (row.status === "recognized" ? row.vehicleTypeCode : null) : null;

export async function classificationOfRead(reader: Reader, anprEventId: string) {
  const [row] = await reader.select().from(vehicleClassificationResultsTable).where(eq(vehicleClassificationResultsTable.anprEventId, anprEventId)).limit(1);
  return row ?? null;
}

export async function classificationView(reader: Reader, row: VehicleClassification) {
  const code = row.confirmedTypeCode ?? row.vehicleTypeCode, type = code ? await activeVehicleType(reader, code) : null;
  return {
    id: row.id, label: row.label, vehicleTypeCode: type?.code ?? null, vehicleTypeName: type?.name ?? null, vehicleClass: type?.vehicleClass ?? null, confidence: row.confidence,
    status: row.status as "recognized" | "needs_confirmation" | "unmapped" | "confirmed", needsConfirmation: !type || ["needs_confirmation", "unmapped"].includes(row.status),
  };
}

/**
 * The price rule of a service for one vehicle. With an exact type, only that type's rule counts when the service has
 * rules by type: a type the station does not serve must not be sold at another type's price.
 */
export function pricingRuleFor(rules: WashServicePricingRule[], vehicle: { vehicleType: string; vehicleTypeCode?: string | null }, mode: string) {
  const own = rules.filter((rule) => rule.mode === mode && rule.vehicleType === vehicle.vehicleType);
  return vehicle.vehicleTypeCode && own.some((rule) => rule.vehicleTypeCode) ? own.find((rule) => rule.vehicleTypeCode === vehicle.vehicleTypeCode) : own[0];
}
