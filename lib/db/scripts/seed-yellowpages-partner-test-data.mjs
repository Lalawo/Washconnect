import pg from "pg";

const { Pool } = pg;
const EXPECTED_DATABASE = process.env.DB_SEED_DATABASE_NAME;
const EXPECTED_DEMO_PARTNERS = 340;
const EXPECTED_DEMO_SITES = 1700;
const SOURCE_PREFIX = "YellowPages reference data";
const SOURCE_NOTE = "Public directory listing; not a WashConnect agreement or verification of an operating wash site.";

const partners = [
  {
    code: "YP-REF-CDS",
    organizationCode: "YP-REF-CDS-ORG",
    name: "Công Ty TNHH CDS",
    taxCode: "0311730263",
    partnerTypeCode: "FRANCHISE",
    address: "21 Đại Lộ 3, Phường Phước Long, TP. Hồ Chí Minh (TPHCM)",
    phone: "0902523557",
    email: "mr.tuyennt@gmail.com",
    website: "https://ruaxetudong.com.vn",
    sourceUrl: "https://www.yellowpages.vn/lgs/1187737419/cong-ty-tnhh-cds.html",
    sourceSummary: "YellowPages lists CDS as a manufacturer of automatic car and motorcycle wash systems and a franchisor. This address is the company listing, not a confirmed wash station.",
  },
  {
    code: "YP-REF-CARPLA-HCM",
    organizationCode: "YP-REF-CARPLA-HCM-ORG",
    name: "Công Ty TNHH Dịch Vụ Ô Tô Carpla – Chi Nhánh Hồ Chí Minh",
    taxCode: "0110938494-003",
    partnerTypeCode: "MANAGED_OPERATOR",
    address: "314 Lũy Bán Bích, Phường Tân Phú, TP. Hồ Chí Minh (TPHCM)",
    phone: "0708001555",
    email: "hotro@carpla.vn",
    website: "https://service.carpla.vn",
    sourceUrl: "https://www.yellowpages.vn/lgs/1188030726/cong-ty-tnhh-dich-vu-o-to-carpla-chi-nhanh-ho-chi-minh.html",
    sourceSummary: "YellowPages lists this as an auto service and vehicle-care branch. A car-wash service at this address is not confirmed.",
  },
  {
    code: "YP-REF-HATHANH",
    organizationCode: "YP-REF-HATHANH-ORG",
    name: "Công Ty TNHH Đầu Tư Thương Mại Và Dịch Vụ Ô Tô Hà Thành",
    taxCode: "0107724460",
    partnerTypeCode: "MANAGED_OPERATOR",
    address: "500 Võ Chí Công, Q. Tây Hồ, Hà Nội",
    phone: "0945860505",
    email: "info@otohathanh.com",
    website: "https://otohathanh.com",
    sourceUrl: "https://www.yellowpages.vn/lgs/1187886111/cong-ty-tnhh-dau-tu-thuong-mai-va-dich-vu-o-to-ha-thanh.html",
    sourceSummary: "YellowPages lists auto-service activities and five Hanoi/Bắc Ninh addresses. The listing was updated in 2020; current status and wash operations need confirmation.",
  },
];

const sites = [
  {
    partnerCode: "YP-REF-CDS",
    code: "YP-CDS-HCM-01",
    name: "CDS — địa chỉ doanh nghiệp",
    address: "21 Đại Lộ 3, Phường Phước Long, TP. Hồ Chí Minh (TPHCM)",
    provinceName: "Thành phố Hồ Chí Minh",
    sourceUrl: partners[0].sourceUrl,
    sourceSummary: partners[0].sourceSummary,
  },
  {
    partnerCode: "YP-REF-CARPLA-HCM",
    code: "YP-CARPLA-HCM-01",
    name: "Carpla — chi nhánh TP. Hồ Chí Minh",
    address: "314 Lũy Bán Bích, Phường Tân Phú, TP. Hồ Chí Minh (TPHCM)",
    provinceName: "Thành phố Hồ Chí Minh",
    sourceUrl: partners[1].sourceUrl,
    sourceSummary: partners[1].sourceSummary,
  },
  {
    partnerCode: "YP-REF-HATHANH",
    code: "YP-HATHANH-HN-HQ",
    name: "Ô tô Hà Thành — địa chỉ trụ sở được liệt kê",
    address: "500 Võ Chí Công, Q. Tây Hồ, Hà Nội",
    provinceName: "Hà Nội",
    sourceUrl: partners[2].sourceUrl,
    sourceSummary: partners[2].sourceSummary,
  },
  {
    partnerCode: "YP-REF-HATHANH",
    code: "YP-HATHANH-HN-01",
    name: "Ô tô Hà Thành — địa chỉ chi nhánh 1",
    address: "685 Lạc Long Quân, Tây Hồ, Hà Nội",
    provinceName: "Hà Nội",
    sourceUrl: partners[2].sourceUrl,
    sourceSummary: partners[2].sourceSummary,
  },
  {
    partnerCode: "YP-REF-HATHANH",
    code: "YP-HATHANH-HN-02",
    name: "Ô tô Hà Thành — địa chỉ chi nhánh 2",
    address: "300 Trần Điền, Hoàng Mai, Hà Nội",
    provinceName: "Hà Nội",
    sourceUrl: partners[2].sourceUrl,
    sourceSummary: partners[2].sourceSummary,
  },
  {
    partnerCode: "YP-REF-HATHANH",
    code: "YP-HATHANH-HN-03",
    name: "Ô tô Hà Thành — địa chỉ chi nhánh 3",
    address: "16 Tố Hữu, Q. Hà Đông, Hà Nội",
    provinceName: "Hà Nội",
    sourceUrl: partners[2].sourceUrl,
    sourceSummary: partners[2].sourceSummary,
  },
  {
    partnerCode: "YP-REF-HATHANH",
    code: "YP-HATHANH-BN-01",
    name: "Ô tô Hà Thành — địa chỉ chi nhánh 4",
    address: "156 Đường Nguyễn Đăng Đạo, P. Đại Phúc, Bắc Ninh",
    provinceName: "Bắc Ninh",
    sourceUrl: partners[2].sourceUrl,
    sourceSummary: partners[2].sourceSummary,
  },
];

function requireDevelopmentTarget() {
  if (process.env.DB_SEED_TARGET !== "development") {
    throw new Error("Set DB_SEED_TARGET=development explicitly. Production seeding is not supported.");
  }
  if (process.env.NODE_ENV === "production" || process.env.REPLIT_DEPLOYMENT || process.env.REPLIT_DEPLOYMENT_ID) {
    throw new Error("This seed only runs in the Replit development workspace.");
  }
  if (!process.env.DATABASE_URL) {
    throw new Error("The development DATABASE_URL is unavailable.");
  }
  if (!EXPECTED_DATABASE) {
    throw new Error("Set DB_SEED_DATABASE_NAME to the expected development database name.");
  }
}

function mapSearchUrl(address) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}

requireDevelopmentTarget();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 1,
  application_name: "washconnect-yellowpages-reference-seed",
});
const client = await pool.connect();

try {
  await client.query("BEGIN");
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", ["washconnect:yellowpages-reference-seed"]);

  const environment = (await client.query(
    "SELECT current_database() AS database_name, current_setting('transaction_read_only') AS read_only",
  )).rows[0];
  if (environment?.database_name !== EXPECTED_DATABASE || environment?.read_only !== "off") {
    throw new Error("Connected database did not match the explicitly approved development target.");
  }

  const counts = (await client.query(`
    SELECT
      (SELECT COUNT(*)::int FROM partners WHERE partner_code LIKE 'DEMO-%') AS demo_partners,
      (SELECT COUNT(*)::int FROM locations l
        LEFT JOIN partners p ON p.id = l.partner_id
        WHERE l.location_code LIKE 'DEMO-%' OR p.partner_code LIKE 'DEMO-%') AS demo_sites,
      (SELECT COUNT(*)::int FROM partners
        WHERE partner_code NOT LIKE 'DEMO-%'
          AND partner_code NOT IN ('YP-REF-CDS', 'YP-REF-CARPLA-HCM', 'YP-REF-HATHANH')) AS protected_partners,
      (SELECT COUNT(*)::int FROM locations l
        LEFT JOIN partners p ON p.id = l.partner_id
        WHERE l.location_code NOT LIKE 'DEMO-%'
          AND COALESCE(p.partner_code, '') NOT LIKE 'DEMO-%'
          AND l.location_code NOT LIKE 'YP-%') AS protected_sites
  `)).rows[0];
  if (
    counts.demo_partners !== EXPECTED_DEMO_PARTNERS ||
    counts.demo_sites !== EXPECTED_DEMO_SITES ||
    counts.protected_partners !== 2 ||
    counts.protected_sites !== 5
  ) {
    throw new Error(
      `Dataset changed since review; expected 340 demo partners, 1,700 demo sites, 2 protected partners, and 5 protected sites, found ${JSON.stringify(counts)}. No changes were committed.`,
    );
  }

  for (const partner of partners) {
    const [byCode, byTax] = await Promise.all([
      client.query("SELECT id, organization_id, tax_code, onboarding_review_note FROM partners WHERE partner_code = $1", [partner.code]),
      client.query("SELECT partner_code FROM partners WHERE tax_code = $1", [partner.taxCode]),
    ]);
    if (byTax.rows[0] && byTax.rows[0].partner_code !== partner.code) {
      throw new Error(`Tax code ${partner.taxCode} is already attached to a different partner. No changes were committed.`);
    }
    if (byCode.rows[0] && !String(byCode.rows[0].onboarding_review_note ?? "").startsWith(SOURCE_PREFIX)) {
      throw new Error(`Partner code ${partner.code} already exists outside this source seed. No changes were committed.`);
    }
  }

  const sourceCodes = partners.map((partner) => partner.code);
  const sourceSiteCodes = sites.map((site) => site.code);
  await client.query(
    `UPDATE partners
        SET status = 'suspended',
            onboarding_status = 'draft',
            onboarding_review_note = CASE
              WHEN onboarding_review_note = '' THEN 'Retired demo fixture; historical records retained.'
              ELSE onboarding_review_note || E'\\nRetired demo fixture; historical records retained.'
            END,
            updated_at = NOW()
      WHERE partner_code LIKE 'DEMO-%'`,
  );

  const retiredSites = await client.query(`
    WITH changed AS (
      UPDATE locations
         SET status = 'suspended', updated_at = NOW()
       WHERE (location_code LIKE 'DEMO-%'
          OR partner_id IN (SELECT id FROM partners WHERE partner_code LIKE 'DEMO-%'))
         AND status <> 'suspended'
       RETURNING id
    )
    INSERT INTO location_status_histories (location_id, previous_status, next_status, reason)
    SELECT id, 'active', 'suspended',
           'Demo dataset retired for YellowPages reference test; site history and transactions retained.'
      FROM changed
    RETURNING location_id
  `);

  const partnerIds = new Map();
  for (const partner of partners) {
    const existingOrg = (await client.query(
      "SELECT id, organization_name FROM organizations WHERE organization_code = $1",
      [partner.organizationCode],
    )).rows[0];
    let organizationId;
    if (existingOrg) {
      if (existingOrg.organization_name !== partner.name) {
        throw new Error(`Organization code ${partner.organizationCode} conflicts with another name.`);
      }
      organizationId = existingOrg.id;
      await client.query(
        "UPDATE organizations SET status = 'suspended', updated_at = NOW() WHERE id = $1",
        [organizationId],
      );
    } else {
      const insertedOrg = await client.query(
        `INSERT INTO organizations (organization_code, organization_name, status)
         VALUES ($1, $2, 'suspended') RETURNING id`,
        [partner.organizationCode, partner.name],
      );
      organizationId = insertedOrg.rows[0].id;
    }

    const existingPartner = (await client.query(
      "SELECT id, organization_id FROM partners WHERE partner_code = $1",
      [partner.code],
    )).rows[0];
    if (existingPartner && existingPartner.organization_id !== organizationId) {
      throw new Error(`Partner ${partner.code} is linked to a different organization.`);
    }

    const reviewNote = `${SOURCE_PREFIX}: ${partner.sourceUrl}\n${partner.sourceSummary}\n${SOURCE_NOTE}\nNot affiliated with WashConnect; keep onboarding in draft and status suspended until independently reviewed.`;
    let partnerId = existingPartner?.id;
    if (partnerId) {
      await client.query(
        `UPDATE partners SET
           partner_type_code = $2, partner_name = $3, tax_code = $4, legal_entity_name = $3,
           registered_address = $5, website_url = $6, onboarding_status = 'draft',
           onboarding_review_note = $7, contact_name = '', contact_email = $8,
           contact_phone = $9, status = 'suspended', updated_at = NOW()
         WHERE id = $1`,
        [partnerId, partner.partnerTypeCode, partner.name, partner.taxCode, partner.address, partner.website, reviewNote, partner.email, partner.phone],
      );
    } else {
      const insertedPartner = await client.query(
        `INSERT INTO partners (
           organization_id, partner_type_code, partner_code, partner_name, tax_code,
           legal_entity_name, registered_address, website_url, onboarding_status,
           onboarding_review_note, contact_name, contact_email, contact_phone, status
         ) VALUES ($1, $2, $3, $4, $5, $4, $6, $7, 'draft', $8, '', $9, $10, 'suspended')
         RETURNING id`,
        [organizationId, partner.partnerTypeCode, partner.code, partner.name, partner.taxCode, partner.address, partner.website, reviewNote, partner.email, partner.phone],
      );
      partnerId = insertedPartner.rows[0].id;
    }
    partnerIds.set(partner.code, partnerId);
  }

  for (const site of sites) {
    const partnerId = partnerIds.get(site.partnerCode);
    const province = (await client.query(
      "SELECT id FROM provinces WHERE province_name = $1 AND status = 'active' LIMIT 1",
      [site.provinceName],
    )).rows[0];
    if (!province) throw new Error(`Active province ${site.provinceName} is missing.`);
    const mapUrl = mapSearchUrl(site.address);
    const managementNotes = `${SOURCE_PREFIX}: ${site.sourceUrl}\n${site.sourceSummary}\nThis is a publicly listed business address, not a confirmed wash station. Map link searches this address; coordinates and operating status are unverified.`;
    const profile = {
      englishName: "",
      siteType: "Public business address — wash operation unverified",
      siteCategory: "YellowPages reference / prospect",
      timezone: "Asia/Ho_Chi_Minh",
      expectedStaffCount: null,
      contacts: [],
      holidaySchedule: [],
      managementNotes,
    };
    const existing = (await client.query(
      "SELECT id, development_profile FROM locations WHERE partner_id = $1 AND location_code = $2",
      [partnerId, site.code],
    )).rows[0];
    let locationId;
    if (existing) {
      const existingNotes = String(existing.development_profile?.managementNotes ?? "");
      if (!existingNotes.startsWith(SOURCE_PREFIX)) {
        throw new Error(`Site code ${site.code} exists outside this source seed.`);
      }
      locationId = existing.id;
      await client.query(
        `UPDATE locations SET
           location_name = $3, province_id = $4, address = $5, google_maps_url = $6,
           development_profile = $7::jsonb, development_type = 'company_owned',
           legal_entity_name = '', tax_code = '', business_registration_number = '',
           property_ownership = 'other', status = 'unassigned', updated_at = NOW()
         WHERE id = $1 AND partner_id = $2`,
        [locationId, partnerId, site.name, province.id, site.address, mapUrl, JSON.stringify(profile)],
      );
    } else {
      const insertedSite = await client.query(
        `INSERT INTO locations (
           partner_id, province_id, location_code, location_name, development_profile,
           address, google_maps_url, development_type, legal_entity_name, tax_code,
           business_registration_number, property_ownership, status
         ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, 'company_owned', '', '', '', 'other', 'unassigned')
         RETURNING id`,
        [partnerId, province.id, site.code, site.name, JSON.stringify(profile), site.address, mapUrl],
      );
      locationId = insertedSite.rows[0].id;
      await client.query(
        `INSERT INTO location_status_histories (location_id, previous_status, next_status, reason)
         VALUES ($1, NULL, 'unassigned', $2)`,
        [locationId, "YellowPages reference only; operating status and WashConnect relationship are unverified."],
      );
    }
    await client.query(
      `INSERT INTO site_setup_progress (location_id, current_step)
       VALUES ($1, 1)
       ON CONFLICT (location_id) DO NOTHING`,
      [locationId],
    );
  }

  await client.query(
    `INSERT INTO audit_logs (
       portal_type, action, module, entity_type, entity_id, after_data
     ) VALUES (
       'system_seed', 'replace_demo_reference_data', 'partner_master', 'dataset',
       'yellowpages-reference-v1', $1::jsonb
     )`,
    [JSON.stringify({
      source: "YellowPages.vn public directory listings",
      retiredDemoPartners: EXPECTED_DEMO_PARTNERS,
      retiredDemoSites: EXPECTED_DEMO_SITES,
      sourcedPartners: partners.length,
      sourcedSiteAddresses: sites.length,
      preservedUnrelatedPartners: counts.protected_partners,
      preservedUnrelatedSites: counts.protected_sites,
      preservedHistoricalTransactions: true,
      sourcePartnerCodes: sourceCodes,
      sourceSiteCodes,
    })],
  );

  const finalCounts = (await client.query(`
    SELECT
      (SELECT COUNT(*)::int FROM partners WHERE partner_code LIKE 'DEMO-%' AND status = 'suspended') AS retired_demo_partners,
      (SELECT COUNT(*)::int FROM locations l
        LEFT JOIN partners p ON p.id = l.partner_id
        WHERE (l.location_code LIKE 'DEMO-%' OR p.partner_code LIKE 'DEMO-%')
          AND l.status = 'suspended') AS retired_demo_sites,
      (SELECT COUNT(*)::int FROM partners WHERE partner_code LIKE 'YP-REF-%') AS sourced_partners,
      (SELECT COUNT(*)::int FROM locations WHERE location_code LIKE 'YP-%' AND status = 'unassigned') AS sourced_sites
  `)).rows[0];
  if (
    finalCounts.retired_demo_partners !== EXPECTED_DEMO_PARTNERS ||
    finalCounts.retired_demo_sites !== EXPECTED_DEMO_SITES ||
    finalCounts.sourced_partners !== partners.length ||
    finalCounts.sourced_sites !== sites.length
  ) {
    throw new Error(`Post-seed validation failed: ${JSON.stringify(finalCounts)}.`);
  }

  await client.query("COMMIT");
  console.log(JSON.stringify({
    database: environment.database_name,
    retiredDemoPartners: EXPECTED_DEMO_PARTNERS,
    retiredDemoSites: EXPECTED_DEMO_SITES,
    statusHistoryRows: retiredSites.rowCount,
    sourcedPartners: partners.length,
    sourcedSiteAddresses: sites.length,
    preservedUnrelatedPartners: counts.protected_partners,
    preservedUnrelatedSites: counts.protected_sites,
    recordsRemainUnapprovedAndNonoperational: true,
  }, null, 2));
} catch (error) {
  await client.query("ROLLBACK");
  console.error(error);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
