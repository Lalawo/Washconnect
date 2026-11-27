import { and, eq, inArray, or, sql, type SQL } from "drizzle-orm";
import { db, franchiseLocationProposalsTable as proposals, locationsTable as locations, partnersTable as partners } from "@workspace/db";
import type { AccessContext } from "./access-control";
import { DossierError } from "./siteDossierPolicy";

export type DossierTarget = { partnerId: string; proposalId: string | null; locationId: string | null; name: string };

/** Unlike partner expansion, a site scope must never grant access to sibling sites. */
export async function dossierScope(context: AccessContext, write = false) {
  if (context.isPlatformAdmin) return { proposal: undefined, location: undefined };
  const scopes = context.scopes.filter(s => !write || ["MANAGE", "ADMIN"].includes(s.accessLevel.toUpperCase()));
  const ids = (type: string) => scopes.filter(s => s.scopeType === type && s.scopeId).map(s => s.scopeId!);
  const partnerIds = ids("PARTNER");
  const organizations = ids("ORGANIZATION");
  if (organizations.length) {
    const rows = await db.select({ id: partners.id }).from(partners).where(inArray(partners.organizationId, organizations));
    partnerIds.push(...rows.map(r => r.id));
  }
  const siteIds = ids("LOCATION");
  const brandIds = ids("BRAND");
  const conditions: SQL[] = [];
  if (partnerIds.length) conditions.push(inArray(locations.partnerId, partnerIds));
  if (siteIds.length) conditions.push(inArray(locations.id, siteIds));
  if (brandIds.length) conditions.push(inArray(locations.brandId, brandIds));
  const location = conditions.length ? or(...conditions)! : sql`false`;
  const proposalConditions: SQL[] = [
    inArray(proposals.locationId, db.select({ id: locations.id }).from(locations).where(location)),
  ];
  if (partnerIds.length) proposalConditions.push(inArray(proposals.partnerId, partnerIds));
  return { location, proposal: or(...proposalConditions) };
}

export async function resolveDossierTarget(
  context: AccessContext, type: "proposal" | "site", id: string, write = false,
): Promise<DossierTarget> {
  const scope = await dossierScope(context, write);
  if (type === "proposal") {
    const [proposal] = await db.select({
      partnerId: proposals.partnerId, proposalId: proposals.id, locationId: proposals.locationId, name: proposals.locationName,
    }).from(proposals).where(and(eq(proposals.id, id), scope.proposal)).limit(1);
    if (proposal) {
      if (proposal.locationId) {
        const [site] = await db.select({ partnerId: locations.partnerId }).from(locations).where(eq(locations.id, proposal.locationId));
        if (!site || site.partnerId !== proposal.partnerId) throw new DossierError(409, "Đối tác của đề xuất và site không khớp. Cần đối chiếu hồ sơ trước khi tiếp tục.");
      }
      return proposal;
    }
  } else {
    const [site] = await db.select({ partnerId: locations.partnerId, locationId: locations.id, name: locations.locationName })
      .from(locations).where(and(eq(locations.id, id), scope.location)).limit(1);
    if (site?.partnerId) {
      const links = await db.select({ id: proposals.id, partnerId: proposals.partnerId }).from(proposals)
        .where(eq(proposals.locationId, site.locationId)).limit(2);
      if (links.length > 1) throw new DossierError(409, "Site đang liên kết nhiều đề xuất. Cần đối chiếu trước khi mở hồ sơ ngân sách.");
      if (links[0] && links[0].partnerId !== site.partnerId) throw new DossierError(409, "Đối tác của đề xuất và site không khớp.");
      return { ...site, partnerId: site.partnerId, proposalId: links[0]?.id ?? null };
    }
  }
  throw new DossierError(404, "Không tìm thấy hồ sơ trong phạm vi được cấp.");
}
