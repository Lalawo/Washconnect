import { Router, type IRouter } from "express";
import { and, asc, eq, inArray } from "drizzle-orm";
import {
  CreateVehicleTypeProfileBody,
  ListVehicleTypeProfilesResponse,
  UpdateVehicleTypeProfileBody,
  UpdateVehicleTypeProfileParams,
  UpdateVehicleTypeProfileResponse,
} from "@workspace/api-zod";
import {
  db,
  platformWashModelsTable,
  vehicleTypeProfilesTable,
  vehicleTypesTable,
} from "@workspace/db";
import { requirePermission, type AccessContext } from "../lib/access-control";
import { recordTenancyAudit } from "./tenancy";

const router: IRouter = Router();
const readVehicleTypes = requirePermission("tenancy.read");
const writeVehicleTypes = requirePermission("tenancy.write", { platformOnly: true });

function isUniqueViolation(error: unknown, depth = 0): boolean {
  if (!error || typeof error !== "object" || depth > 5) return false;
  const candidate = error as { code?: unknown; cause?: unknown };
  return candidate.code === "23505" || isUniqueViolation(candidate.cause, depth + 1);
}

/** The vehicle type must exist, be in use (or already held) and belong to the same price group. */
async function validateTypeMapping(input: {
  vehicleClass: string;
  washTypeCode: string;
  supportedWashModels: string[];
}, heldTypeCode: string | null = null) {
  const [type] = await db.select().from(vehicleTypesTable).where(eq(vehicleTypesTable.typeCode, input.washTypeCode)).limit(1);
  if (!type || (type.status !== "active" && type.typeCode !== heldTypeCode)) return "Loại xe chuẩn không tồn tại hoặc đã ngừng dùng.";
  // Pickups and vans may be priced as commercial vehicles while using the car lines.
  if (type.operationalClass !== input.vehicleClass && !(input.vehicleClass === "commercial" && type.operationalClass === "car")) {
    return "Nhóm xe không khớp với loại xe dùng cho tương thích mô hình rửa.";
  }
  if (new Set(input.supportedWashModels).size !== input.supportedWashModels.length) {
    return "Không thể chọn trùng mô hình rửa.";
  }
  return null;
}

async function validateActiveWashModels(codes: string[]) {
  const active = codes.length
    ? await db.select({ modelCode: platformWashModelsTable.modelCode })
      .from(platformWashModelsTable)
      .where(and(
        inArray(platformWashModelsTable.modelCode, codes),
        eq(platformWashModelsTable.status, "active"),
      ))
    : [];
  return active.length === codes.length;
}

router.get("/v1/tenancy/vehicle-types", readVehicleTypes, async (_req, res): Promise<void> => {
  const rows = await db.select().from(vehicleTypeProfilesTable)
    .orderBy(asc(vehicleTypeProfilesTable.sortOrder), asc(vehicleTypeProfilesTable.typeName));
  res.json(ListVehicleTypeProfilesResponse.parse(rows));
});

router.post("/v1/tenancy/vehicle-types", writeVehicleTypes, async (req, res): Promise<void> => {
  const parsed = CreateVehicleTypeProfileBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const input = {
    ...parsed.data,
    typeCode: parsed.data.typeCode.trim().toUpperCase(),
    typeName: parsed.data.typeName.trim(),
    supportedWashModels: [...new Set(parsed.data.supportedWashModels)],
  };
  const mappingError = await validateTypeMapping(input);
  if (mappingError) {
    res.status(400).json({ error: mappingError });
    return;
  }
  if (!(await validateActiveWashModels(input.supportedWashModels))) {
    res.status(400).json({ error: "Mô hình rửa được chọn không tồn tại hoặc đang tạm ngưng." });
    return;
  }
  try {
    const [profile] = await db.insert(vehicleTypeProfilesTable).values(input).returning();
    await recordTenancyAudit(
      res.locals.accessContext as AccessContext,
      "create",
      "vehicle_type_profile",
      profile!.id,
      { typeCode: profile!.typeCode, typeName: profile!.typeName, status: profile!.status },
    );
    res.status(201).json(profile);
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Mã loại xe đã tồn tại." });
      return;
    }
    throw error;
  }
});

router.patch("/v1/tenancy/vehicle-types/:id", writeVehicleTypes, async (req, res): Promise<void> => {
  const params = UpdateVehicleTypeProfileParams.safeParse(req.params);
  const parsed = UpdateVehicleTypeProfileBody.safeParse(req.body);
  if (!params.success || !parsed.success || Object.keys(parsed.data ?? {}).length === 0) {
    res.status(400).json({
      error: !params.success
        ? params.error.message
        : !parsed.success
          ? parsed.error.message
          : "Cần có trường cập nhật.",
    });
    return;
  }
  const [before] = await db.select().from(vehicleTypeProfilesTable)
    .where(eq(vehicleTypeProfilesTable.id, params.data.id)).limit(1);
  if (!before) {
    res.status(404).json({ error: "Không tìm thấy loại xe." });
    return;
  }
  const update = {
    ...parsed.data,
    ...(parsed.data.typeName === undefined ? {} : { typeName: parsed.data.typeName.trim() }),
    ...(parsed.data.supportedWashModels === undefined
      ? {}
      : { supportedWashModels: [...new Set(parsed.data.supportedWashModels)] }),
    updatedAt: new Date(),
  };
  const next = { ...before, ...update };
  const mappingError = await validateTypeMapping(next, before.washTypeCode);
  if (mappingError) {
    res.status(400).json({ error: mappingError });
    return;
  }
  if (!(await validateActiveWashModels(next.supportedWashModels))) {
    res.status(400).json({ error: "Mô hình rửa được chọn không tồn tại hoặc đang tạm ngưng." });
    return;
  }
  try {
    const [profile] = await db.update(vehicleTypeProfilesTable)
      .set(update)
      .where(eq(vehicleTypeProfilesTable.id, params.data.id))
      .returning();
    if (!profile) {
      res.status(404).json({ error: "Không tìm thấy loại xe." });
      return;
    }
    await recordTenancyAudit(
      res.locals.accessContext as AccessContext,
      "update",
      "vehicle_type_profile",
      profile.id,
      { typeName: profile.typeName, status: profile.status },
      { typeName: before.typeName, status: before.status },
    );
    res.json(UpdateVehicleTypeProfileResponse.parse(profile));
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Mã loại xe đã tồn tại." });
      return;
    }
    throw error;
  }
});

export default router;
