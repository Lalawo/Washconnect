import { Router, type IRouter } from "express";
import { and, asc, eq } from "drizzle-orm";
import {
  CreateCountryBody,
  CreateDistrictBody,
  CreateWardBody,
  ListCountriesResponse,
  ListDistrictsQueryParams,
  ListDistrictsResponse,
  ListWardsQueryParams,
  ListWardsResponse,
  UpdateCountryBody,
  UpdateCountryParams,
  UpdateCountryResponse,
  UpdateDistrictBody,
  UpdateDistrictParams,
  UpdateDistrictResponse,
  UpdateWardBody,
  UpdateWardParams,
  UpdateWardResponse,
} from "@workspace/api-zod";
import {
  countriesTable,
  db,
  districtsTable,
  provincesTable,
  wardsTable,
} from "@workspace/db";
import { requirePermission, type AccessContext } from "../lib/access-control";
import { recordTenancyAudit } from "./tenancy";

const router: IRouter = Router();

router.get(
  "/v1/tenancy/countries",
  requirePermission("tenancy.read"),
  async (_req, res, next): Promise<void> => {
    try {
      const rows = await db.select().from(countriesTable).orderBy(asc(countriesTable.countryName));
      res.json(ListCountriesResponse.parse(rows));
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/v1/tenancy/countries",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const parsed = CreateCountryBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const [country] = await db.insert(countriesTable).values({
        countryCode: parsed.data.countryCode.trim().toUpperCase(),
        countryName: parsed.data.countryName.trim(),
      }).returning();
      await recordTenancyAudit(
        res.locals.accessContext as AccessContext,
        "create",
        "country",
        country.id,
        { countryCode: country.countryCode, countryName: country.countryName },
      );
      res.status(201).json(country);
    } catch (error) {
      next(error);
    }
  },
);

router.patch(
  "/v1/tenancy/countries/:id",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const params = UpdateCountryParams.safeParse(req.params);
      const parsed = UpdateCountryBody.safeParse(req.body);
      if (!params.success || !parsed.success || Object.keys(parsed.data ?? {}).length === 0) {
        res.status(400).json({ error: !params.success ? params.error.message : !parsed.success ? parsed.error.message : "No fields to update." });
        return;
      }
      const [before] = await db.select().from(countriesTable)
        .where(eq(countriesTable.id, params.data.id)).limit(1);
      if (!before) {
        res.status(404).json({ error: "Country not found." });
        return;
      }
      const [country] = await db.update(countriesTable)
        .set({
          ...parsed.data,
          countryName: parsed.data.countryName?.trim(),
          updatedAt: new Date(),
        })
        .where(eq(countriesTable.id, params.data.id))
        .returning();
      await recordTenancyAudit(
        res.locals.accessContext as AccessContext,
        "update",
        "country",
        country.id,
        { countryName: country.countryName, status: country.status },
        { countryName: before.countryName, status: before.status },
      );
      res.json(UpdateCountryResponse.parse(country));
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/v1/tenancy/districts",
  requirePermission("tenancy.read"),
  async (req, res, next): Promise<void> => {
    try {
      const parsed = ListDistrictsQueryParams.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const rows = await db.select().from(districtsTable)
        .where(eq(districtsTable.provinceId, parsed.data.provinceId))
        .orderBy(asc(districtsTable.districtName));
      res.json(ListDistrictsResponse.parse(rows));
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/v1/tenancy/districts",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const parsed = CreateDistrictBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const [province] = await db.select({ id: provincesTable.id })
        .from(provincesTable)
        .where(and(eq(provincesTable.id, parsed.data.provinceId), eq(provincesTable.status, "active")))
        .limit(1);
      if (!province) {
        res.status(404).json({ error: "Active province not found." });
        return;
      }
      const [district] = await db.insert(districtsTable).values({
        ...parsed.data,
        districtCode: parsed.data.districtCode.trim().toUpperCase(),
        districtName: parsed.data.districtName.trim(),
      }).returning();
      await recordTenancyAudit(
        res.locals.accessContext as AccessContext,
        "create",
        "district",
        district.id,
        { provinceId: district.provinceId, districtCode: district.districtCode, districtName: district.districtName },
      );
      res.status(201).json(district);
    } catch (error) {
      next(error);
    }
  },
);

router.patch(
  "/v1/tenancy/districts/:id",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const params = UpdateDistrictParams.safeParse(req.params);
      const parsed = UpdateDistrictBody.safeParse(req.body);
      if (!params.success || !parsed.success || Object.keys(parsed.data ?? {}).length === 0) {
        res.status(400).json({ error: !params.success ? params.error.message : !parsed.success ? parsed.error.message : "No fields to update." });
        return;
      }
      const [before] = await db.select().from(districtsTable)
        .where(eq(districtsTable.id, params.data.id)).limit(1);
      if (!before) {
        res.status(404).json({ error: "District not found." });
        return;
      }
      if (parsed.data.provinceId) {
        const [province] = await db.select({ id: provincesTable.id }).from(provincesTable)
          .where(and(eq(provincesTable.id, parsed.data.provinceId), eq(provincesTable.status, "active")))
          .limit(1);
        if (!province) {
          res.status(404).json({ error: "Active province not found." });
          return;
        }
      }
      const [district] = await db.update(districtsTable)
        .set({ ...parsed.data, districtName: parsed.data.districtName?.trim(), updatedAt: new Date() })
        .where(eq(districtsTable.id, params.data.id))
        .returning();
      await recordTenancyAudit(
        res.locals.accessContext as AccessContext,
        "update",
        "district",
        district.id,
        { provinceId: district.provinceId, districtName: district.districtName, status: district.status },
        { provinceId: before.provinceId, districtName: before.districtName, status: before.status },
      );
      res.json(UpdateDistrictResponse.parse(district));
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/v1/tenancy/wards",
  requirePermission("tenancy.read"),
  async (req, res, next): Promise<void> => {
    try {
      const parsed = ListWardsQueryParams.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const rows = await db.select().from(wardsTable)
        .where(eq(wardsTable.districtId, parsed.data.districtId))
        .orderBy(asc(wardsTable.wardName));
      res.json(ListWardsResponse.parse(rows));
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/v1/tenancy/wards",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const parsed = CreateWardBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const [district] = await db.select({ id: districtsTable.id })
        .from(districtsTable)
        .innerJoin(provincesTable, eq(districtsTable.provinceId, provincesTable.id))
        .where(and(
          eq(districtsTable.id, parsed.data.districtId),
          eq(districtsTable.status, "active"),
          eq(provincesTable.status, "active"),
        ))
        .limit(1);
      if (!district) {
        res.status(404).json({ error: "Active district and province not found." });
        return;
      }
      const [ward] = await db.insert(wardsTable).values({
        ...parsed.data,
        wardCode: parsed.data.wardCode.trim().toUpperCase(),
        wardName: parsed.data.wardName.trim(),
      }).returning();
      await recordTenancyAudit(
        res.locals.accessContext as AccessContext,
        "create",
        "ward",
        ward.id,
        { districtId: ward.districtId, wardCode: ward.wardCode, wardName: ward.wardName },
      );
      res.status(201).json(ward);
    } catch (error) {
      next(error);
    }
  },
);

router.patch(
  "/v1/tenancy/wards/:id",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const params = UpdateWardParams.safeParse(req.params);
      const parsed = UpdateWardBody.safeParse(req.body);
      if (!params.success || !parsed.success || Object.keys(parsed.data ?? {}).length === 0) {
        res.status(400).json({ error: !params.success ? params.error.message : !parsed.success ? parsed.error.message : "No fields to update." });
        return;
      }
      const [before] = await db.select().from(wardsTable)
        .where(eq(wardsTable.id, params.data.id)).limit(1);
      if (!before) {
        res.status(404).json({ error: "Ward not found." });
        return;
      }
      if (parsed.data.districtId) {
        const [district] = await db.select({ id: districtsTable.id })
          .from(districtsTable)
          .innerJoin(provincesTable, eq(districtsTable.provinceId, provincesTable.id))
          .where(and(
            eq(districtsTable.id, parsed.data.districtId),
            eq(districtsTable.status, "active"),
            eq(provincesTable.status, "active"),
          ))
          .limit(1);
        if (!district) {
          res.status(404).json({ error: "Active district and province not found." });
          return;
        }
      }
      const [ward] = await db.update(wardsTable)
        .set({ ...parsed.data, wardName: parsed.data.wardName?.trim(), updatedAt: new Date() })
        .where(eq(wardsTable.id, params.data.id))
        .returning();
      await recordTenancyAudit(
        res.locals.accessContext as AccessContext,
        "update",
        "ward",
        ward.id,
        { districtId: ward.districtId, wardName: ward.wardName, status: ward.status },
        { districtId: before.districtId, wardName: before.wardName, status: before.status },
      );
      res.json(UpdateWardResponse.parse(ward));
    } catch (error) {
      next(error);
    }
  },
);

export default router;
