import { randomBytes, randomUUID } from "node:crypto";
import { Router, type IRouter } from "express";
import { and, eq, inArray, isNull } from "drizzle-orm";
import {
  appUsersTable,
  auditLogsTable,
  customerBusinessesTable,
  customerBusinessMembersTable,
  db,
  usersTable,
  vehicleCustomerLinksTable,
  vehiclePlateHistoryTable,
  vehiclesTable,
} from "@workspace/db";
import {
  CommitCustomerImportBody,
  CommitVehicleImportBody,
  CreateCustomerBody,
  CreateVehicleBody,
  PreviewCustomerImportBody,
  PreviewCustomerImportResponse,
  PreviewVehicleImportBody,
  PreviewVehicleImportResponse,
  CommitCustomerImportResponse,
  CommitVehicleImportResponse,
  type MasterDataImportResult,
  type MasterDataImportSourceRow,
} from "@workspace/api-zod";
import { requirePermission } from "../lib/access-control";

const router: IRouter = Router();
type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type ImportRow = MasterDataImportResult["rows"][number];
type PreparedRow<T> = { result: ImportRow; data?: T };

function normalizePlate(value: string) {
  return value.trim().toUpperCase().replace(/\s+/g, " ");
}

function plateKey(value: string) {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function isUniqueViolation(error: unknown, depth = 0): boolean {
  if (!error || typeof error !== "object" || depth > 5) return false;
  const value = error as { code?: unknown; cause?: unknown };
  return value.code === "23505" || isUniqueViolation(value.cause, depth + 1);
}

function rowResult(row: MasterDataImportSourceRow): ImportRow {
  return { line: row.line, values: row.values, errors: [], imported: false };
}

function finishResult(rows: ImportRow[], importedCount = 0, committed = false): MasterDataImportResult {
  const validCount = rows.filter(({ errors }) => errors.length === 0).length;
  return {
    totalCount: rows.length,
    validCount,
    importedCount,
    rejectedCount: rows.length - (committed ? importedCount : validCount),
    rows,
  };
}

function duplicateKeys(rows: MasterDataImportSourceRow[], keyFor: (row: MasterDataImportSourceRow) => string) {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = keyFor(row);
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return new Set([...counts].filter(([, count]) => count > 1).map(([key]) => key));
}

async function validateCustomerRows(tx: DbTransaction, rows: MasterDataImportSourceRow[]) {
  const phoneKey = (row: MasterDataImportSourceRow) => row.values.phone?.trim() ?? "";
  const taxKey = (row: MasterDataImportSourceRow) =>
    row.values.customerType?.trim() === "business" ? row.values.taxCode?.trim() ?? "" : "";
  const phones = [...new Set(rows.map(phoneKey).filter(Boolean))];
  const taxCodes = [...new Set(rows.map(taxKey).filter(Boolean))];
  const existingCustomers = phones.length
    ? await tx.select({ phone: usersTable.phone }).from(usersTable)
        .where(inArray(usersTable.phone, phones))
    : [];
  const existingBusinesses = taxCodes.length
    ? await tx.select({ taxCode: customerBusinessesTable.taxCode }).from(customerBusinessesTable)
        .where(inArray(customerBusinessesTable.taxCode, taxCodes))
    : [];
  const existingPhones = new Set(existingCustomers.map(({ phone }) => phone.trim()));
  const existingTaxCodes = new Set(existingBusinesses.map(({ taxCode }) => taxCode).filter((value): value is string => Boolean(value)));
  const repeatedPhones = duplicateKeys(rows, phoneKey);
  const repeatedTaxCodes = duplicateKeys(rows, taxKey);

  return rows.map((source): PreparedRow<ReturnType<typeof CreateCustomerBody.parse>> => {
    const result = rowResult(source);
    const values = source.values;
    const candidate = CreateCustomerBody.safeParse({
      name: values.name?.trim() ?? "",
      phone: phoneKey(source),
      email: values.email?.trim() || null,
      customerType: values.customerType?.trim() || "individual",
      businessName: values.businessName?.trim() || null,
      taxCode: values.taxCode?.trim() || null,
      businessRole: values.businessRole?.trim() || undefined,
    });
    if (!candidate.success) result.errors.push(...candidate.error.issues.map(({ message }) => message));
    if (candidate.success && candidate.data.customerType === "business" && !candidate.data.businessName) {
      result.errors.push("Khách hàng doanh nghiệp cần có tên pháp lý.");
    }
    const phone = phoneKey(source);
    if (phone && existingPhones.has(phone)) result.errors.push("Số điện thoại đã có hồ sơ; không tự gộp hoặc ghi đè.");
    if (phone && repeatedPhones.has(phone)) result.errors.push("Số điện thoại bị lặp trong tệp; hãy giữ lại một dòng.");
    const taxCode = taxKey(source);
    if (taxCode && existingTaxCodes.has(taxCode)) result.errors.push("Mã số thuế đã có hồ sơ; không ghi đè dữ liệu doanh nghiệp.");
    if (taxCode && repeatedTaxCodes.has(taxCode)) result.errors.push("Mã số thuế bị lặp trong tệp; hãy giữ lại một dòng.");
    return { result, ...(candidate.success && !result.errors.length ? { data: candidate.data } : {}) };
  });
}

async function validateVehicleRows(tx: DbTransaction, rows: MasterDataImportSourceRow[]) {
  const rawPlates = rows.map((row) => normalizePlate(row.values.plateNumber ?? ""));
  const plateKeys = [...new Set(rawPlates.map(plateKey).filter(Boolean))];
  const customerPhones = [...new Set(rows.map((row) => row.values.customerPhone?.trim() ?? "").filter(Boolean))];
  const customers = customerPhones.length
    ? await tx.select({ id: usersTable.id, phone: usersTable.phone }).from(usersTable)
        .where(and(eq(usersTable.role, "customer"), inArray(usersTable.phone, customerPhones)))
    : [];
  const activeHistory = plateKeys.length
    ? await tx.select({ normalizedPlate: vehiclePlateHistoryTable.normalizedPlate })
        .from(vehiclePlateHistoryTable)
        .where(and(
          inArray(vehiclePlateHistoryTable.normalizedPlate, plateKeys),
          isNull(vehiclePlateHistoryTable.effectiveTo),
        ))
    : [];
  const existingVehicles = await tx.select({ plateNumber: vehiclesTable.plateNumber }).from(vehiclesTable);
  const customerIdByPhone = new Map(customers.map(({ id, phone }) => [phone.trim(), id]));
  const existingPlates = new Set([
    ...activeHistory.map(({ normalizedPlate }) => normalizedPlate),
    ...existingVehicles.map(({ plateNumber }) => plateKey(plateNumber)),
  ]);
  const repeatedPlates = duplicateKeys(rows, (row) => plateKey(normalizePlate(row.values.plateNumber ?? "")));

  return rows.map((source): PreparedRow<ReturnType<typeof CreateVehicleBody.parse>> => {
    const result = rowResult(source);
    const values = source.values;
    const customerPhone = values.customerPhone?.trim() ?? "";
    const customerId = customerIdByPhone.get(customerPhone);
    if (!customerId) result.errors.push("Không tìm thấy khách hàng theo số điện thoại.");
    const plateNumber = normalizePlate(values.plateNumber ?? "");
    const key = plateKey(plateNumber);
    const candidate = customerId
      ? CreateVehicleBody.safeParse({
          plateNumber,
          vehicleType: values.vehicleType?.trim() ?? "",
          brand: values.brand?.trim() || null,
          model: values.model?.trim() || null,
          color: values.color?.trim() || null,
          notes: values.notes?.trim() || null,
          customerId,
          relationshipType: values.relationshipType?.trim() || "owner",
        })
      : null;
    if (candidate && !candidate.success) result.errors.push(...candidate.error.issues.map(({ message }) => message));
    if (key && existingPlates.has(key)) result.errors.push("Biển số đã được sử dụng; không tự gộp hoặc ghi đè.");
    if (key && repeatedPlates.has(key)) result.errors.push("Biển số bị lặp trong tệp; hãy giữ lại một dòng.");
    return { result, ...(candidate?.success && !result.errors.length ? { data: candidate.data } : {}) };
  });
}

async function preview(
  type: "customers" | "vehicles",
  rows: MasterDataImportSourceRow[],
): Promise<MasterDataImportResult> {
  return db.transaction(async (tx) => {
    const prepared = type === "customers"
      ? await validateCustomerRows(tx, rows)
      : await validateVehicleRows(tx, rows);
    return finishResult(prepared.map(({ result }) => result));
  });
}

async function commit(
  type: "customers" | "vehicles",
  actor: typeof appUsersTable.$inferSelect,
  rows: MasterDataImportSourceRow[],
): Promise<MasterDataImportResult> {
  return db.transaction(async (tx) => {
    const prepared = type === "customers"
      ? await validateCustomerRows(tx, rows)
      : await validateVehicleRows(tx, rows);
    let importedCount = 0;

    for (const row of prepared) {
      if (!row.data || row.result.errors.length) continue;
      try {
        await tx.transaction(async (rowTx) => {
          if (type === "customers") {
            const customer = row.data as ReturnType<typeof CreateCustomerBody.parse>;
            const [created] = await rowTx.insert(usersTable).values({
              name: customer.name.trim(),
              phone: customer.phone.trim(),
              email: customer.email?.trim() ?? null,
              passwordHash: `disabled:${randomBytes(32).toString("hex")}`,
              role: "customer",
              customerType: customer.customerType,
            }).returning({ id: usersTable.id });
            if (customer.customerType === "business" && customer.businessName) {
              const [business] = await rowTx.insert(customerBusinessesTable).values({
                legalName: customer.businessName.trim(),
                taxCode: customer.taxCode?.trim() || null,
                contactName: customer.name.trim(),
                contactEmail: customer.email?.trim() ?? "",
                contactPhone: customer.phone.trim(),
              }).returning({ id: customerBusinessesTable.id });
              await rowTx.insert(customerBusinessMembersTable).values({
                businessId: business!.id,
                customerId: created!.id,
                memberRole: customer.businessRole ?? "owner",
              });
            }
          } else {
            const vehicle = row.data as ReturnType<typeof CreateVehicleBody.parse>;
            const plateNumber = normalizePlate(vehicle.plateNumber);
            const [created] = await rowTx.insert(vehiclesTable).values({
              plateNumber,
              vehicleType: vehicle.vehicleType,
              brand: vehicle.brand ?? null,
              model: vehicle.model ?? null,
              color: vehicle.color ?? null,
              notes: vehicle.notes ?? null,
              customerId: vehicle.customerId,
            }).returning({ id: vehiclesTable.id });
            await rowTx.insert(vehiclePlateHistoryTable).values({
              vehicleId: created!.id,
              plateNumber,
              normalizedPlate: plateKey(plateNumber),
              source: "initial",
            });
            await rowTx.insert(vehicleCustomerLinksTable).values({
              vehicleId: created!.id,
              customerId: vehicle.customerId,
              relationshipType: vehicle.relationshipType ?? "owner",
            });
          }
        });
        row.result.imported = true;
        importedCount += 1;
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        row.result.errors.push(
          type === "customers"
            ? "Thông tin trùng với hồ sơ vừa được tạo; dòng này không được ghi."
            : "Biển số vừa được sử dụng; dòng này không được ghi.",
        );
      }
    }

    const result = finishResult(prepared.map(({ result }) => result), importedCount, true);
    await tx.insert(auditLogsTable).values({
      userId: actor.id,
      portalType: "super_admin",
      action: "bulk_imported",
      module: type === "customers" ? "customers" : "vehicles",
      entityType: `${type}_import_batch`,
      entityId: randomUUID(),
      afterData: {
        totalCount: result.totalCount,
        importedCount: result.importedCount,
        rejectedCount: result.rejectedCount,
        rows: result.rows.map(({ line, imported, errors }) => ({ line, imported, errors })),
      },
    });
    return result;
  });
}

router.post(
  "/customers/import/preview",
  requirePermission("customers.write", { platformOnly: true }),
  async (req, res): Promise<void> => {
    const parsed = PreviewCustomerImportBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    res.json(PreviewCustomerImportResponse.parse(await preview("customers", parsed.data.rows)));
  },
);

router.post(
  "/customers/import/commit",
  requirePermission("customers.write", { platformOnly: true }),
  async (req, res): Promise<void> => {
    const parsed = CommitCustomerImportBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const actor = res.locals.appUser as typeof appUsersTable.$inferSelect | undefined;
    if (!actor) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }
    res.json(CommitCustomerImportResponse.parse(await commit("customers", actor, parsed.data.rows)));
  },
);

router.post(
  "/vehicles/import/preview",
  requirePermission("vehicles.write", { platformOnly: true }),
  async (req, res): Promise<void> => {
    const parsed = PreviewVehicleImportBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    res.json(PreviewVehicleImportResponse.parse(await preview("vehicles", parsed.data.rows)));
  },
);

router.post(
  "/vehicles/import/commit",
  requirePermission("vehicles.write", { platformOnly: true }),
  async (req, res): Promise<void> => {
    const parsed = CommitVehicleImportBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const actor = res.locals.appUser as typeof appUsersTable.$inferSelect | undefined;
    if (!actor) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }
    res.json(CommitVehicleImportResponse.parse(await commit("vehicles", actor, parsed.data.rows)));
  },
);

export default router;
