import { siteCanOperate } from "../lib/siteLaunchApproval";
import { Router, type IRouter, type Response } from "express";
import { and, desc, eq, isNull } from "drizzle-orm";
import {
  CreateAnprEventBody,
  CreateAnprEventResponse,
  ListAnprEventsQueryParams,
  ListAnprEventsResponse,
  ReviewAnprEventBody,
  ReviewAnprEventParams,
  ReviewAnprEventResponse,
} from "@workspace/api-zod";
import {
  anprEventsTable,
  anprReviewDecisionsTable,
  auditLogsTable,
  branchesTable,
  db,
  locationsTable,
  locationLanesTable,
  vehiclePlateHistoryTable,
  vehicleRecognitionResultsTable,
  vehiclesTable,
  washVisitEventsTable,
  washVisitStatusHistoriesTable,
  washVisitsTable,
} from "@workspace/db";
import { findBranchCustomerAtBranch } from "../lib/branch-customers";
import { recognizePlate } from "../lib/recognition-adapter";
import { validateWashModelChoice, washModeForModel } from "../lib/wash-model-decisions";

const router: IRouter = Router();

function normalizePlate(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, " ");
}

function plateKey(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function actorId(res: Response): string | null {
  const actor = res.locals.appUser as { id?: string } | undefined;
  return actor?.id ?? null;
}

function publicVisitId(): string {
  return `WV-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
}

async function selectEventViews(where: ReturnType<typeof eq> | ReturnType<typeof and>) {
  return db
    .select({
      event: anprEventsTable,
      branchId: locationsTable.legacyBranchId,
      partnerId: locationsTable.partnerId,
      brandId: locationsTable.brandId,
      laneCode: locationLanesTable.laneCode,
      recognition: vehicleRecognitionResultsTable,
      decision: anprReviewDecisionsTable,
      visitId: washVisitsTable.id,
    })
    .from(anprEventsTable)
    .innerJoin(locationsTable, eq(locationsTable.id, anprEventsTable.locationId))
    .leftJoin(locationLanesTable, eq(locationLanesTable.id, anprEventsTable.laneId))
    .leftJoin(vehicleRecognitionResultsTable, eq(vehicleRecognitionResultsTable.eventId, anprEventsTable.id))
    .leftJoin(anprReviewDecisionsTable, eq(anprReviewDecisionsTable.eventId, anprEventsTable.id))
    .leftJoin(washVisitsTable, eq(washVisitsTable.anprEventId, anprEventsTable.id))
    .where(where)
    .orderBy(desc(anprEventsTable.capturedAt));
}

function mapEventView(row: Awaited<ReturnType<typeof selectEventViews>>[number]) {
  const result = row.recognition;
  if (!result || row.branchId === null || !row.laneCode) {
    throw new Error(`Recognition event ${row.event.id} is missing its required location, lane, or result.`);
  }
  return CreateAnprEventResponse.parse({
    id: row.event.id,
    branchId: row.branchId,
    locationId: row.event.locationId,
    laneCode: row.laneCode,
    source: row.event.source,
    externalEventId: row.event.externalEventId,
    rawPlate: row.event.rawPlate,
    normalizedPlate: row.event.normalizedPlate,
    capturedAt: row.event.capturedAt,
    processingStatus: row.event.processingStatus,
    receivedAt: row.event.receivedAt,
    providerLabel: result.providerLabel,
    demoOnly: result.resultPayload.demoOnly === true,
    confidence: result.confidence,
    recognizedPlate: result.recognizedPlate,
    candidateVehicleId: result.candidateVehicleId,
    decision: row.decision?.decision ?? null,
    acceptedPlate: row.decision?.acceptedPlate ?? null,
    reviewReason: row.decision?.reason || null,
    reviewedBy: row.decision?.actorId ?? null,
    reviewedAt: row.decision?.createdAt ?? null,
    visitId: row.visitId ?? null,
  });
}

async function getAnprEventView(id: string) {
  const rows = await selectEventViews(eq(anprEventsTable.id, id));
  return rows[0] ? mapEventView(rows[0]) : null;
}

router.get("/operations/anpr/events", async (req, res): Promise<void> => {
  const parsed = ListAnprEventsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const rows = await selectEventViews(
    parsed.data.status
      ? and(
          eq(locationsTable.legacyBranchId, parsed.data.branchId),
          eq(anprEventsTable.processingStatus, parsed.data.status),
        )
      : eq(locationsTable.legacyBranchId, parsed.data.branchId),
  );
  res.json(ListAnprEventsResponse.parse(rows.slice(0, 100).map(mapEventView)));
});

router.post("/operations/anpr/events", async (req, res): Promise<void> => {
  const parsed = CreateAnprEventBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const recognition = recognizePlate({
    rawPlate: parsed.data.rawPlate,
    confidence: parsed.data.confidence,
    source: parsed.data.source,
  });
  if (recognition.normalizedPlate.length < 2) {
    res.status(400).json({ error: "Biển số cần có ít nhất hai ký tự chữ hoặc số." });
    return;
  }

  const result = await db.transaction(async (tx) => {
    const [location] = await tx
      .select({ id: locationsTable.id })
      .from(locationsTable)
      .innerJoin(branchesTable, eq(branchesTable.id, locationsTable.legacyBranchId))
      .where(eq(branchesTable.id, parsed.data.branchId))
      .limit(1);
    if (!location) return { kind: "location_missing" as const };
    const [lane] = await tx
      .select({ id: locationLanesTable.id })
      .from(locationLanesTable)
      .where(and(
        eq(locationLanesTable.locationId, location.id),
        eq(locationLanesTable.laneCode, parsed.data.laneCode),
        eq(locationLanesTable.status, "active"),
      ))
      .limit(1);
    if (!lane) return { kind: "lane_missing" as const };

    const [event] = await tx
      .insert(anprEventsTable)
      .values({
        locationId: location.id,
        laneId: lane.id,
        source: parsed.data.source,
        externalEventId: parsed.data.externalEventId.trim(),
        rawPlate: normalizePlate(parsed.data.rawPlate),
        normalizedPlate: recognition.normalizedPlate,
        capturedAt: new Date(),
        processingStatus: "review_required",
        receivedBy: actorId(res),
        payload: recognition.payload,
      })
      .onConflictDoNothing({
        target: [
          anprEventsTable.locationId,
          anprEventsTable.source,
          anprEventsTable.externalEventId,
        ],
      })
      .returning({ id: anprEventsTable.id });

    if (!event) {
      const [existing] = await tx
        .select({ id: anprEventsTable.id })
        .from(anprEventsTable)
        .where(and(
          eq(anprEventsTable.locationId, location.id),
          eq(anprEventsTable.source, parsed.data.source),
          eq(anprEventsTable.externalEventId, parsed.data.externalEventId.trim()),
        ))
        .limit(1);
      return existing ? { kind: "existing" as const, id: existing.id } : { kind: "conflict" as const };
    }

    await tx.insert(vehicleRecognitionResultsTable).values({
      eventId: event.id,
      locationId: location.id,
      providerCode: recognition.providerCode,
      providerLabel: recognition.providerLabel,
      recognizedPlate: recognition.recognizedPlate,
      normalizedPlate: recognition.normalizedPlate,
      confidence: recognition.confidence,
      candidateVehicleId: null,
      resultPayload: recognition.payload,
    });
    return { kind: "created" as const, id: event.id };
  });

  if (result.kind === "location_missing") {
    res.status(404).json({ error: "Cơ sở chưa được liên kết với Location." });
    return;
  }
  if (result.kind === "lane_missing") {
    res.status(404).json({ error: "Không tìm thấy làn vào đang hoạt động tại Location này." });
    return;
  }
  if (result.kind === "conflict") {
    res.status(409).json({ error: "Không thể đọc lại sự kiện ANPR trùng mã." });
    return;
  }

  const event = await getAnprEventView(result.id);
  if (!event) {
    res.status(500).json({ error: "Không thể đọc lại sự kiện nhận dạng vừa ghi." });
    return;
  }
  res.status(result.kind === "created" ? 201 : 200).json(event);
});

router.post("/operations/anpr/events/:id/review", async (req, res): Promise<void> => {
  const params = ReviewAnprEventParams.safeParse(req.params);
  const parsed = ReviewAnprEventBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const actor = actorId(res);
  if (!actor) {
    res.status(401).json({ error: "Không xác định được nhân viên đang thao tác." });
    return;
  }
  const acceptedPlateInput = parsed.data.acceptedPlate?.trim();
  if (
    parsed.data.decision === "rejected" &&
    !parsed.data.reason?.trim()
  ) {
    res.status(400).json({ error: "Cần nhập lý do từ chối kết quả nhận dạng." });
    return;
  }
  if (parsed.data.updateVehicleMaster && (
    !parsed.data.masterVehicleId ||
    !parsed.data.masterUpdateReason?.trim()
  )) {
    res.status(400).json({ error: "Cập nhật hồ sơ xe cần chọn xe và ghi rõ lý do." });
    return;
  }
  if (parsed.data.updateVehicleMaster) {
    const context = res.locals.accessContext as {
      isPlatformAdmin?: boolean;
      permissions?: string[];
    } | undefined;
    if (!context?.isPlatformAdmin || !context.permissions?.includes("vehicles.write")) {
      res.status(403).json({ error: "Chỉ Super Admin có quyền cập nhật hồ sơ xe đã xác minh." });
      return;
    }
  }

  const customerKind = parsed.data.customerKind ?? (parsed.data.customerId ? "customer" : "walkin");
  if (customerKind === "customer" && !parsed.data.customerId) {
    res.status(400).json({ error: "Chọn hồ sơ khách hàng thuộc cơ sở này." });
    return;
  }
  if (customerKind === "walkin" && parsed.data.customerId) {
    res.status(400).json({ error: "Khách vãng lai không thể gắn hồ sơ khách hàng." });
    return;
  }
  const customer = customerKind === "customer" && parsed.data.customerId
    ? await findBranchCustomerAtBranch(parsed.data.branchId, parsed.data.customerId)
    : null;
  if (customerKind === "customer" && !customer) {
    res.status(404).json({ error: "Không tìm thấy hồ sơ khách hàng tại cơ sở này." });
    return;
  }

  const result = await db.transaction(async (tx) => {
    const [event] = await tx
      .select()
      .from(anprEventsTable)
      .where(eq(anprEventsTable.id, params.data.id))
      .for("update");
    if (!event) return { kind: "event_missing" as const };
    const [location] = await tx
      .select({
        id: locationsTable.id,
        branchId: locationsTable.legacyBranchId,
        partnerId: locationsTable.partnerId,
        brandId: locationsTable.brandId,
      })
      .from(locationsTable)
      .where(eq(locationsTable.id, event.locationId))
      .limit(1);
    if (!location || location.branchId !== parsed.data.branchId) {
      return { kind: "event_missing" as const };
    }
    if (parsed.data.decision === "accepted" && !await siteCanOperate(location.id, tx)) {
      return { kind: "launch_not_approved" as const };
    }

    const [existingDecision] = await tx
      .select()
      .from(anprReviewDecisionsTable)
      .where(eq(anprReviewDecisionsTable.eventId, event.id))
      .limit(1);
    if (existingDecision) {
      if (existingDecision.decision !== parsed.data.decision) {
        return { kind: "conflicting_review" as const };
      }
      return { kind: "already_reviewed" as const, eventId: event.id, visitId: await getLinkedVisitId(tx, event.id) };
    }

    if (event.processingStatus !== "review_required") {
      return { kind: "conflicting_review" as const };
    }
    const [recognitionResult] = await tx
      .select()
      .from(vehicleRecognitionResultsTable)
      .where(and(
        eq(vehicleRecognitionResultsTable.eventId, event.id),
        eq(vehicleRecognitionResultsTable.locationId, event.locationId),
      ))
      .limit(1);
    if (!recognitionResult) return { kind: "result_missing" as const };
    if (parsed.data.decision === "accepted" && recognitionResult.confidence < 80 && !acceptedPlateInput) {
      return { kind: "low_confidence_confirmation_required" as const };
    }

    const acceptedPlate = parsed.data.decision === "accepted"
      ? normalizePlate(acceptedPlateInput || recognitionResult.recognizedPlate)
      : null;
    if (acceptedPlate !== null && plateKey(acceptedPlate).length < 2) {
      return { kind: "invalid_plate" as const };
    }

    let visitId: number | null = null;
    if (parsed.data.decision === "accepted") {
      const vehicleType = parsed.data.vehicleType ?? "car";
      const requestedMode = parsed.data.mode ?? washModeForModel(parsed.data.washModelCode) ?? "manual";
      const modelChoice = await validateWashModelChoice({
        branchId: parsed.data.branchId,
        locationId: location.id,
        vehicleType,
        mode: requestedMode,
        washModelCode: parsed.data.washModelCode,
      }, tx);
      if (!modelChoice.ok) {
        return { kind: "wash_model_unavailable" as const, message: modelChoice.error };
      }
      if (parsed.data.updateVehicleMaster && parsed.data.masterVehicleId) {
        const [masterVehicle] = await tx
          .select()
          .from(vehiclesTable)
          .where(and(
            eq(vehiclesTable.id, parsed.data.masterVehicleId),
            isNull(vehiclesTable.mergedIntoVehicleId),
          ))
          .for("update");
        if (!masterVehicle) return { kind: "master_vehicle_missing" as const };
        const updatedAt = new Date();
        const before = {
          plateNumber: masterVehicle.plateNumber,
          vehicleType: masterVehicle.vehicleType,
        };
        const nextPlateKey = plateKey(acceptedPlate!);
        if (plateKey(masterVehicle.plateNumber) !== nextPlateKey) {
          const [activePlate] = await tx
            .select()
            .from(vehiclePlateHistoryTable)
            .where(and(
              eq(vehiclePlateHistoryTable.vehicleId, masterVehicle.id),
              isNull(vehiclePlateHistoryTable.effectiveTo),
            ))
            .for("update")
            .limit(1);
          if (activePlate) {
            await tx.update(vehiclePlateHistoryTable)
              .set({ effectiveTo: updatedAt })
              .where(eq(vehiclePlateHistoryTable.id, activePlate.id));
          }
          await tx.insert(vehiclePlateHistoryTable).values({
            vehicleId: masterVehicle.id,
            plateNumber: acceptedPlate!,
            normalizedPlate: nextPlateKey,
            source: "anpr_review",
            effectiveFrom: updatedAt,
          });
          await tx.update(vehiclesTable)
            .set({ plateNumber: acceptedPlate! })
            .where(eq(vehiclesTable.id, masterVehicle.id));
        }
        await tx.insert(auditLogsTable).values({
          userId: actor,
          portalType: "super_admin",
          partnerId: location.partnerId,
          brandId: location.brandId,
          locationId: location.id,
          action: "anpr_review_master_update",
          module: "vehicles",
          entityType: "vehicle",
          entityId: String(masterVehicle.id),
          beforeData: before,
          afterData: {
            plateNumber: acceptedPlate,
            vehicleType: masterVehicle.vehicleType,
            reason: parsed.data.masterUpdateReason!.trim(),
            eventId: event.id,
          },
        });
      }

      const plate = acceptedPlate!;
      const [createdVisit] = await tx
        .insert(washVisitsTable)
        .values({
          publicId: publicVisitId(),
          branchId: parsed.data.branchId,
          locationId: location.id,
          anprEventId: event.id,
          plateNumber: plate,
          detectedPlate: recognitionResult.recognizedPlate,
          confidence: recognitionResult.confidence,
          lane: (await tx.select({ laneCode: locationLanesTable.laneCode })
            .from(locationLanesTable)
            .where(eq(locationLanesTable.id, event.laneId!))
            .limit(1))[0]?.laneCode ?? "ANPR",
          vehicleType,
          customerName: customer?.name ?? parsed.data.customer?.trim() ?? "Khách vãng lai",
          customerKind,
          customerId: customer?.id ?? null,
          vehicleId: parsed.data.updateVehicleMaster ? parsed.data.masterVehicleId ?? null : null,
          washMode: modelChoice.mode,
          status: "waiting",
        })
        .returning({ id: washVisitsTable.id });
      if (!createdVisit) return { kind: "visit_create_failed" as const };
      visitId = createdVisit.id;
      await tx.insert(washVisitEventsTable).values({
        visitId,
        eventType: "arrival",
        message: `Xe được tiếp nhận sau khi nhân viên xác nhận kết quả ${recognitionResult.providerLabel}${modelChoice.modelCode ? ` · Wash Model ${modelChoice.modelCode}` : ""}.`,
        actorId: actor,
      });
      await tx.insert(washVisitStatusHistoriesTable).values({
        visitId,
        locationId: location.id,
        previousStatus: null,
        nextStatus: "waiting",
        action: "anpr_review_accept",
        reason: parsed.data.reason?.trim() ?? "",
        actorId: actor,
      });
    }

    const reviewReason = parsed.data.reason?.trim()
      || (parsed.data.updateVehicleMaster ? parsed.data.masterUpdateReason!.trim() : "");
    await tx.insert(anprReviewDecisionsTable).values({
      eventId: event.id,
      resultId: recognitionResult.id,
      locationId: event.locationId,
      decision: parsed.data.decision,
      acceptedPlate,
      reason: reviewReason,
      masterUpdateConfirmed: parsed.data.updateVehicleMaster ?? false,
      masterVehicleId: parsed.data.updateVehicleMaster ? parsed.data.masterVehicleId ?? null : null,
      actorId: actor,
    });
    await tx.update(anprEventsTable)
      .set({ processingStatus: parsed.data.decision })
      .where(eq(anprEventsTable.id, event.id));
    return {
      kind: "reviewed" as const,
      eventId: event.id,
      visitId,
    };
  });

  if (result.kind === "event_missing") {
    res.status(404).json({ error: "Không tìm thấy sự kiện tại cơ sở đã chọn." });
    return;
  }
  if (result.kind === "launch_not_approved") {
    res.status(409).json({ error: "Trạm chưa có phê duyệt khai trương hợp lệ.", code: "SITE_LAUNCH_NOT_APPROVED" });
    return;
  }
  if (result.kind === "conflicting_review") {
    res.status(409).json({ error: "Sự kiện này đã được xử lý bằng một quyết định khác." });
    return;
  }
  if (result.kind === "result_missing") {
    res.status(409).json({ error: "Sự kiện chưa có kết quả nhận dạng để kiểm tra." });
    return;
  }
  if (result.kind === "low_confidence_confirmation_required") {
    res.status(400).json({ error: "Kết quả có độ tin cậy thấp; cần nhập lại biển số đã kiểm tra." });
    return;
  }
  if (result.kind === "invalid_plate") {
    res.status(400).json({ error: "Biển số xác nhận cần có ít nhất hai ký tự chữ hoặc số." });
    return;
  }
  if (result.kind === "master_vehicle_missing") {
    res.status(404).json({ error: "Không tìm thấy xe trong master đã chọn." });
    return;
  }
  if (result.kind === "visit_create_failed") {
    res.status(500).json({ error: "Không thể tạo lượt xe sau khi xác nhận ANPR." });
    return;
  }
  if (result.kind === "wash_model_unavailable") {
    res.status(409).json({ error: result.message, code: "WASH_MODEL_UNAVAILABLE" });
    return;
  }

  const eventView = await getAnprEventView(result.eventId);
  if (!eventView) {
    res.status(500).json({ error: "Không thể đọc lại kết quả kiểm tra ANPR." });
    return;
  }
  let visit = null;
  if (result.visitId) {
    const [visitRow] = await db
      .select()
      .from(washVisitsTable)
      .where(eq(washVisitsTable.id, result.visitId))
      .limit(1);
    if (visitRow) {
      const { getOperationVisitView } = await import("./operations");
      visit = await getOperationVisitView(visitRow.id);
    }
  }
  res.json(ReviewAnprEventResponse.parse({ event: eventView, visit }));
});

async function getLinkedVisitId(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  eventId: string,
): Promise<number | null> {
  const [visit] = await tx
    .select({ id: washVisitsTable.id })
    .from(washVisitsTable)
    .where(eq(washVisitsTable.anprEventId, eventId))
    .limit(1);
  return visit?.id ?? null;
}

export default router;
