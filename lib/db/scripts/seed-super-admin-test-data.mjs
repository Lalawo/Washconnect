import pg from "pg";

const { Pool } = pg;
const FIXTURE = "TEST-SA-001";
const FIXTURE_DATE = "2026-11-27";
const EXPECTED_DATABASE = process.env.DB_SEED_DATABASE_NAME;

function requireDevelopmentTarget() {
  if (process.env.DB_SEED_TARGET !== "development") {
    throw new Error("Set DB_SEED_TARGET=development explicitly. Production seeding is not supported.");
  }
  if (
    process.env.NODE_ENV === "production" ||
    process.env.REPLIT_DEPLOYMENT ||
    process.env.REPLIT_DEPLOYMENT_ID
  ) {
    throw new Error("This seed only runs in the Replit development workspace.");
  }
  if (!process.env.DATABASE_URL) {
    throw new Error("The development DATABASE_URL is unavailable.");
  }
  if (!EXPECTED_DATABASE) {
    throw new Error("Set DB_SEED_DATABASE_NAME to the expected development database name.");
  }
}

async function ensureRow(client, label, insertSql, values, lookupSql, lookupValues, validate) {
  const inserted = await client.query(insertSql, values);
  let row = inserted.rows[0];
  const created = Boolean(row);
  if (!row) row = (await client.query(lookupSql, lookupValues)).rows[0];
  if (!row || !validate(row)) {
    throw new Error(`Could not safely reuse the TEST fixture for ${label}; transaction cancelled.`);
  }
  result[label] = created ? "created" : "reused";
  return row;
}

async function ensureRelated(client, label, lookupSql, lookupValues, insertSql, insertValues, validate = () => true) {
  let row = (await client.query(lookupSql, lookupValues)).rows[0];
  let created = false;
  if (!row) {
    row = (await client.query(insertSql, insertValues)).rows[0];
    created = Boolean(row);
  }
  if (!row) row = (await client.query(lookupSql, lookupValues)).rows[0];
  if (!row || !validate(row)) {
    throw new Error(`Could not safely reuse the TEST fixture for ${label}; transaction cancelled.`);
  }
  result[label] = created ? "created" : "reused";
  return row;
}

const result = {};
requireDevelopmentTarget();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 1,
  application_name: "washconnect-super-admin-test-seed",
});
const client = await pool.connect();

try {
  await client.query("BEGIN");
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", ["washconnect:super-admin-test-seed"]);

  const environment = (await client.query(
    "SELECT current_database() AS database_name, current_setting('transaction_read_only') AS read_only",
  )).rows[0];
  if (environment?.database_name !== EXPECTED_DATABASE || environment?.read_only !== "off") {
    throw new Error("Connected database did not match the explicitly approved development target.");
  }

  const requiredTables = [
    "partners", "locations", "branches", "users", "vehicles", "service_catalog_items",
    "loyalty_programs", "service_packages", "commercial_orders", "wash_visits",
  ];
  const tableCheck = await client.query(
    "SELECT name, to_regclass('public.' || name) IS NOT NULL AS available FROM unnest($1::text[]) AS name",
    [requiredTables],
  );
  const missing = tableCheck.rows.filter((row) => !row.available).map((row) => row.name);
  if (missing.length) {
    throw new Error(`Required development tables are missing: ${missing.join(", ")}. No data was written.`);
  }

  const newConfigurationTables = (await client.query(
    `SELECT
       to_regclass('public.franchise_location_proposal_wash_models') IS NOT NULL AS proposal_model_links,
       to_regclass('public.partner_wash_model_permissions') IS NOT NULL AS partner_model_permissions,
       to_regclass('public.wash_model_pricing_rules') IS NOT NULL AS model_pricing_rules,
       to_regclass('public.service_categories') IS NOT NULL AS service_categories,
       to_regclass('public.service_master_details') IS NOT NULL AS service_master_details,
       to_regclass('public.service_addons') IS NOT NULL AS service_addons,
       to_regclass('public.service_package_items') IS NOT NULL AS package_items,
       to_regclass('public.service_package_price_history') IS NOT NULL AS package_price_history,
       to_regclass('public.partner_package_assignments') IS NOT NULL AS partner_assignments,
       to_regclass('public.site_package_assignments') IS NOT NULL AS site_assignments`,
  )).rows[0];

  const site = (await client.query(
    `SELECT l.id AS location_id, l.partner_id, l.province_id, l.legacy_branch_id AS branch_id
       FROM locations l
       JOIN partners p ON p.id = l.partner_id
       JOIN branches b ON b.id = l.legacy_branch_id
      WHERE l.status = 'active' AND p.status = 'active'
      ORDER BY l.location_code
      LIMIT 1`,
  )).rows[0];
  if (!site) throw new Error("No active partner site with a legacy branch exists; no fixture can be linked safely.");

  const model = (await client.query(
    "SELECT id, model_code FROM wash_models WHERE status = 'active' ORDER BY model_code LIMIT 1",
  )).rows[0];
  if (model) {
    await ensureRow(
      client,
      "TEST site wash-model assignment",
      `INSERT INTO location_wash_models (location_id, wash_model_id, enabled, effective_from, status)
       VALUES ($1, $2, true, $3, 'active')
       ON CONFLICT (location_id, wash_model_id, effective_from) DO NOTHING
       RETURNING id, location_id, wash_model_id, enabled, status`,
      [site.location_id, model.id, FIXTURE_DATE],
      "SELECT id, location_id, wash_model_id, enabled, status FROM location_wash_models WHERE location_id = $1 AND wash_model_id = $2 AND effective_from = $3",
      [site.location_id, model.id, FIXTURE_DATE],
      (row) => row.location_id === site.location_id && row.wash_model_id === model.id && row.enabled && row.status === "active",
    );
  }
  const vehicleType = (await client.query(
    "SELECT type_code FROM vehicle_types WHERE type_code = 'CAR' AND status = 'active' LIMIT 1",
  )).rows[0];
  const testActor = await ensureRow(
    client,
    "TEST audit actor",
    `INSERT INTO app_users (clerk_user_id, email, display_name, status)
     VALUES ($1, $2, $3, 'suspended')
     ON CONFLICT (clerk_user_id) DO NOTHING
     RETURNING id, clerk_user_id, email, display_name`,
    ["test-fixture:super-admin-seed", "test-seed@invalid.example", "TEST Seed Fixture (no login)"],
    "SELECT id, clerk_user_id, email, display_name FROM app_users WHERE clerk_user_id = $1",
    ["test-fixture:super-admin-seed"],
    (row) => row.email === "test-seed@invalid.example" && row.display_name === "TEST Seed Fixture (no login)",
  );

  const customer = await ensureRow(
    client,
    "TEST customer",
    `INSERT INTO users (name, phone, email, password_hash, role, customer_type)
     VALUES ($1, $2, $3, 'disabled:test-fixture', 'customer', 'individual')
     ON CONFLICT (phone) DO NOTHING
     RETURNING id, name, phone, email`,
    ["TEST Customer One", "TEST-SA-001-CUSTOMER", "test-customer-001@example.invalid"],
    "SELECT id, name, phone, email FROM users WHERE phone = $1",
    ["TEST-SA-001-CUSTOMER"],
    (row) => row.name === "TEST Customer One" && row.email === "test-customer-001@example.invalid",
  );
  const businessDriver = await ensureRow(
    client,
    "TEST business driver",
    `INSERT INTO users (name, phone, email, password_hash, role, customer_type)
     VALUES ($1, $2, $3, 'disabled:test-fixture', 'customer', 'individual')
     ON CONFLICT (phone) DO NOTHING
     RETURNING id, name, phone, email`,
    ["TEST Business Driver", "TEST-SA-001-DRIVER", "test-driver-001@example.invalid"],
    "SELECT id, name, phone, email FROM users WHERE phone = $1",
    ["TEST-SA-001-DRIVER"],
    (row) => row.name === "TEST Business Driver" && row.email === "test-driver-001@example.invalid",
  );
  const business = await ensureRow(
    client,
    "TEST customer business",
    `INSERT INTO customer_businesses (legal_name, tax_code, contact_name, contact_email, contact_phone, status)
     VALUES ('TEST Fleet Company', 'TEST-TAX-SA-001', $1, $2, $3, 'active')
     ON CONFLICT (tax_code) DO NOTHING
     RETURNING id, legal_name, tax_code, status`,
    [customer.name, customer.email, customer.phone],
    "SELECT id, legal_name, tax_code, status FROM customer_businesses WHERE tax_code = 'TEST-TAX-SA-001'",
    [],
    (row) => row.legal_name === "TEST Fleet Company" && row.status === "active",
  );
  const businessDepartment = await ensureRelated(
    client,
    "TEST business department",
    "SELECT id, business_id FROM customer_business_departments WHERE business_id = $1 AND department_name = 'TEST Operations'",
    [business.id],
    `INSERT INTO customer_business_departments (business_id, department_name, status)
     VALUES ($1, 'TEST Operations', 'active') RETURNING id, business_id`,
    [business.id],
    (row) => Number(row.business_id) === Number(business.id),
  );
  for (const [member, role, label] of [
    [customer, "owner", "TEST business owner"],
    [businessDriver, "driver", "TEST business driver membership"],
  ]) {
    await ensureRelated(
      client,
      label,
      "SELECT id, business_id, customer_id, member_role FROM customer_business_members WHERE business_id = $1 AND customer_id = $2 AND member_role = $3 AND status = 'active'",
      [business.id, member.id, role],
      `INSERT INTO customer_business_members (business_id, customer_id, department_id, member_role, status)
       VALUES ($1, $2, $3, $4, 'active') RETURNING id, business_id, customer_id, member_role`,
      [business.id, member.id, businessDepartment.id, role],
      (row) => Number(row.business_id) === Number(business.id) &&
        Number(row.customer_id) === Number(member.id) && row.member_role === role,
    );
  }
  const businessLocation = await ensureRelated(
    client,
    "TEST business location",
    "SELECT id, business_id, linked_branch_id FROM customer_business_locations WHERE business_id = $1 AND location_name = 'TEST Fleet Depot'",
    [business.id],
    `INSERT INTO customer_business_locations (business_id, location_name, address, contact_name, contact_phone, linked_branch_id, status)
     VALUES ($1, 'TEST Fleet Depot', 'TEST development address', $2, $3, $4, 'active')
     RETURNING id, business_id, linked_branch_id`,
    [business.id, customer.name, customer.phone, site.branch_id],
    (row) => Number(row.business_id) === Number(business.id) &&
      Number(row.linked_branch_id) === Number(site.branch_id),
  );

  const vehicleOne = await ensureRelated(
    client,
    "TEST vehicle 1",
    "SELECT id, customer_id, plate_number, notes FROM vehicles WHERE plate_number = $1 ORDER BY id LIMIT 1 FOR UPDATE",
    ["TESTPLATE0001"],
    `INSERT INTO vehicles (customer_id, plate_number, vehicle_type, canonical_vehicle_type_code, brand, model, color, notes)
     VALUES ($1, 'TESTPLATE0001', 'car', $2, 'TEST Brand', 'TEST Model A', 'White', 'TEST fixture only')
     RETURNING id, customer_id, plate_number, notes`,
    [customer.id, vehicleType?.type_code ?? null],
    (row) => Number(row.customer_id) === Number(customer.id) && row.notes === "TEST fixture only",
  );
  const vehicleTwo = await ensureRelated(
    client,
    "TEST vehicle 2",
    "SELECT id, customer_id, plate_number, notes FROM vehicles WHERE plate_number = $1 ORDER BY id LIMIT 1 FOR UPDATE",
    ["TESTPLATE0002"],
    `INSERT INTO vehicles (customer_id, plate_number, vehicle_type, canonical_vehicle_type_code, brand, model, color, notes)
     VALUES ($1, 'TESTPLATE0002', 'car', $2, 'TEST Brand', 'TEST Model B', 'Blue', 'TEST fixture only')
     RETURNING id, customer_id, plate_number, notes`,
    [customer.id, vehicleType?.type_code ?? null],
    (row) => Number(row.customer_id) === Number(customer.id) && row.notes === "TEST fixture only",
  );
  const vehicleThree = await ensureRelated(
    client,
    "TEST vehicle 3",
    "SELECT id, customer_id, plate_number, notes FROM vehicles WHERE plate_number = $1 ORDER BY id LIMIT 1 FOR UPDATE",
    ["TESTPLATE0003"],
    `INSERT INTO vehicles (customer_id, plate_number, vehicle_type, canonical_vehicle_type_code, brand, model, color, notes)
     VALUES ($1, 'TESTPLATE0003', 'car', $2, 'TEST Brand', 'TEST Model C', 'Black', 'TEST fixture only')
     RETURNING id, customer_id, plate_number, notes`,
    [customer.id, vehicleType?.type_code ?? null],
    (row) => Number(row.customer_id) === Number(customer.id) && row.notes === "TEST fixture only",
  );
  const motorcycleType = (await client.query(
    "SELECT type_code FROM vehicle_types WHERE type_code = 'MOTORCYCLE' AND status = 'active' LIMIT 1",
  )).rows[0];
  if (!motorcycleType) {
    throw new Error("The active MOTORCYCLE vehicle type is missing; no motorcycle fixture was written.");
  }
  const vehicleFour = await ensureRelated(
    client,
    "TEST motorcycle",
    "SELECT id, customer_id, plate_number, notes FROM vehicles WHERE plate_number = 'TESTPLATE0004' ORDER BY id LIMIT 1 FOR UPDATE",
    [],
    `INSERT INTO vehicles (customer_id, plate_number, vehicle_type, canonical_vehicle_type_code, brand, model, color, notes)
     VALUES ($1, 'TESTPLATE0004', 'motorcycle', $2, 'TEST Brand', 'TEST Motorcycle A', 'Red', 'TEST fixture only')
     RETURNING id, customer_id, plate_number, notes`,
    [customer.id, motorcycleType.type_code],
    (row) => Number(row.customer_id) === Number(customer.id) && row.notes === "TEST fixture only",
  );

  for (const [vehicle, plate] of [
    [vehicleOne, "TESTPLATE0001"],
    [vehicleTwo, "TESTPLATE0002"],
    [vehicleThree, "TESTPLATE0003"],
    [vehicleFour, "TESTPLATE0004"],
  ]) {
    await ensureRelated(
      client,
      `TEST plate history ${plate}`,
      "SELECT id, vehicle_id FROM vehicle_plate_history WHERE vehicle_id = $1 AND normalized_plate = $2 AND effective_to IS NULL LIMIT 1",
      [vehicle.id, plate],
      `INSERT INTO vehicle_plate_history (vehicle_id, plate_number, normalized_plate, source)
       VALUES ($1, $2, $2, 'initial') RETURNING id, vehicle_id`,
      [vehicle.id, plate],
      (row) => Number(row.vehicle_id) === Number(vehicle.id),
    );
    await ensureRelated(
      client,
      `TEST owner link ${plate}`,
      "SELECT id, vehicle_id, customer_id FROM vehicle_customer_links WHERE vehicle_id = $1 AND customer_id = $2 AND relationship_type = 'owner' AND status = 'active' LIMIT 1",
      [vehicle.id, customer.id],
      `INSERT INTO vehicle_customer_links (vehicle_id, customer_id, relationship_type, status)
       VALUES ($1, $2, 'owner', 'active') RETURNING id, vehicle_id, customer_id`,
      [vehicle.id, customer.id],
      (row) => Number(row.vehicle_id) === Number(vehicle.id) && Number(row.customer_id) === Number(customer.id),
    );
  }
  for (const vehicle of [vehicleOne, vehicleTwo, vehicleFour]) {
    await ensureRelated(
      client,
      `TEST business fleet ${vehicle.plate_number}`,
      "SELECT id, business_id, vehicle_id, assigned_customer_id, location_id FROM customer_business_vehicles WHERE business_id = $1 AND vehicle_id = $2 AND status = 'active'",
      [business.id, vehicle.id],
      `INSERT INTO customer_business_vehicles (business_id, vehicle_id, assigned_customer_id, location_id, status, created_by)
       VALUES ($1, $2, $3, $4, 'active', 'TEST_SEED') RETURNING id, business_id, vehicle_id, assigned_customer_id, location_id`,
      [business.id, vehicle.id, businessDriver.id, businessLocation.id],
      (row) => Number(row.business_id) === Number(business.id) &&
        Number(row.vehicle_id) === Number(vehicle.id) &&
        Number(row.assigned_customer_id) === Number(businessDriver.id) &&
        Number(row.location_id) === Number(businessLocation.id),
    );
  }

  await ensureRelated(
    client,
    "TEST customer address",
    "SELECT id, customer_id FROM customer_addresses WHERE customer_id = $1 AND label = 'TEST Home'",
    [customer.id],
    `INSERT INTO customer_addresses (customer_id, address_type, label, recipient_name, address_line, province, country, is_default)
     VALUES ($1, 'home', 'TEST Home', 'TEST Customer One', 'TEST address for development only', 'TEST City', 'Việt Nam', true)
     RETURNING id, customer_id`,
    [customer.id],
    (row) => Number(row.customer_id) === Number(customer.id),
  );
  await ensureRelated(
    client,
    "TEST customer consent",
    "SELECT id, customer_id FROM customer_consents WHERE customer_id = $1 AND purpose = 'test_analytics' AND policy_version = 'TEST-1'",
    [customer.id],
    `INSERT INTO customer_consents (customer_id, purpose, policy_version, decision, source, actor_id)
     VALUES ($1, 'test_analytics', 'TEST-1', 'granted', 'development_seed', 'TEST_SEED')
     RETURNING id, customer_id`,
    [customer.id],
    (row) => Number(row.customer_id) === Number(customer.id),
  );

  const service = await ensureRow(
    client,
    "TEST service master",
    `INSERT INTO service_catalog_items (code, item_type, name, description, status)
     VALUES ('TEST-WASH-STD', 'service', 'TEST Standard Wash', 'Development fixture only; not a real offer.', 'active')
     ON CONFLICT (code) DO NOTHING
     RETURNING id, code, name, description`,
    [],
    "SELECT id, code, name, description FROM service_catalog_items WHERE code = 'TEST-WASH-STD'",
    [],
    (row) => row.name === "TEST Standard Wash" && row.description.includes("Development fixture only"),
  );
  await ensureRelated(
    client,
    "TEST site service assignment",
    "SELECT id, location_id, catalog_item_id FROM location_service_assignments WHERE location_id = $1 AND catalog_item_id = $2 AND effective_from = $3",
    [site.location_id, service.id, FIXTURE_DATE],
    `INSERT INTO location_service_assignments (location_id, catalog_item_id, enabled, effective_from, status)
     VALUES ($1, $2, true, $3, 'active') RETURNING id, location_id, catalog_item_id`,
    [site.location_id, service.id, FIXTURE_DATE],
    (row) => row.location_id === site.location_id && row.catalog_item_id === service.id,
  );

  const priceDate = FIXTURE_DATE;
  const price = await ensureRow(
    client,
    "TEST service price request",
    `INSERT INTO service_price_records (catalog_item_id, scope_type, price, effective_from, status, reason, requested_by)
     VALUES ($1, 'platform', 99000, $2, 'pending', 'TEST fixture: sample price awaiting review', $3)
     ON CONFLICT DO NOTHING
     RETURNING id, catalog_item_id, scope_type, price, effective_from, status, reason`,
    [service.id, priceDate, testActor.id],
    "SELECT id, catalog_item_id, scope_type, price, effective_from, status, reason FROM service_price_records WHERE catalog_item_id = $1 AND scope_type = 'platform' AND effective_from = $2",
    [service.id, priceDate],
    (row) => row.reason.startsWith("TEST fixture") && row.status === "pending",
  );

  const program = await ensureRow(
    client,
    "TEST program",
    `INSERT INTO loyalty_programs
       (program_code, program_name, description, program_type, status, starts_at, ends_at,
        target_audience, covered_vehicle_types, service_codes, partner_ids, branch_ids,
        sales_channels, conditions, version, created_by)
     VALUES
       ('TEST-SA-001-PROGRAM', 'TEST Wash Welcome Program', 'Development fixture only.',
        'promotion', 'active', now() - interval '1 day', now() + interval '90 days',
        ARRAY['individual']::text[], ARRAY['car']::text[], ARRAY['TEST-WASH-STD']::text[],
        ARRAY[$1::text], ARRAY[$2::integer], ARRAY['admin','partner']::text[],
        jsonb_build_object('testData', true), 1, 'TEST_SEED')
     ON CONFLICT (program_code) DO NOTHING
     RETURNING id, program_code, program_name, status`,
    [site.partner_id, site.branch_id],
    "SELECT id, program_code, program_name, status FROM loyalty_programs WHERE program_code = 'TEST-SA-001-PROGRAM'",
    [],
    (row) => row.program_name === "TEST Wash Welcome Program" && row.status === "active",
  );
  await ensureRelated(
    client,
    "TEST program version",
    "SELECT id, program_id FROM loyalty_program_versions WHERE program_id = $1 AND version = 1",
    [program.id],
    `INSERT INTO loyalty_program_versions (program_id, version, status, snapshot, created_by)
     VALUES ($1, 1, 'active', jsonb_build_object('testData', true, 'programCode', 'TEST-SA-001-PROGRAM'), 'TEST_SEED')
     RETURNING id, program_id`,
    [program.id],
    (row) => Number(row.program_id) === Number(program.id),
  );
  await ensureRelated(
    client,
    "TEST program event",
    "SELECT id, program_id FROM loyalty_program_events WHERE program_id = $1 AND version = 1 AND event_type = 'test_seed_created'",
    [program.id],
    `INSERT INTO loyalty_program_events (program_id, version, event_type, actor_id, note)
     VALUES ($1, 1, 'test_seed_created', 'TEST_SEED', 'TEST fixture only')
     RETURNING id, program_id`,
    [program.id],
  );

  const pkg = await ensureRow(
    client,
    "TEST package master",
    `INSERT INTO service_packages
       (program_id, package_code, package_name, description, commerce_type, price, included_uses,
        valid_days, covered_vehicle_types, covered_modes, target_audience, sales_channels, benefits, status)
     VALUES
       ($1, 'TEST-SA-001-PACKAGE', 'TEST 3-Wash Package', 'Development fixture only; no real payment gateway.',
        'wash_uses', 249000, 3, 90, ARRAY['car']::text[], ARRAY['manual']::text[],
        ARRAY['individual']::text[], ARRAY['admin','partner']::text[],
        jsonb_build_array(jsonb_build_object('benefitCode','TEST-WASH-STD','benefitName','TEST Standard Wash',
          'benefitType','service','quantity',3,'serviceCode','TEST-WASH-STD','value',83000)),
        'active')
     ON CONFLICT (package_code) DO NOTHING
     RETURNING id, program_id, package_code, package_name, status`,
    [program.id],
    "SELECT id, program_id, package_code, package_name, status FROM service_packages WHERE package_code = 'TEST-SA-001-PACKAGE'",
    [],
    (row) => Number(row.program_id) === Number(program.id) && row.package_name === "TEST 3-Wash Package" && row.status === "active",
  );
  await ensureRelated(
    client,
    "TEST package branch eligibility",
    "SELECT id, package_id, branch_id FROM service_package_branches WHERE package_id = $1 AND branch_id = $2",
    [pkg.id, site.branch_id],
    `INSERT INTO service_package_branches (package_id, branch_id) VALUES ($1, $2)
     ON CONFLICT (package_id, branch_id) DO NOTHING RETURNING id, package_id, branch_id`,
    [pkg.id, site.branch_id],
    (row) => Number(row.package_id) === Number(pkg.id) && Number(row.branch_id) === Number(site.branch_id),
  );

  const businessProgram = await ensureRow(
    client,
    "TEST business program",
    `INSERT INTO loyalty_programs
       (program_code, program_name, description, program_type, status, starts_at, ends_at,
        target_audience, covered_vehicle_types, service_codes, partner_ids, branch_ids,
        sales_channels, conditions, version, created_by)
     VALUES
       ('TEST-SA-001-BIZ-PROGRAM', 'TEST Fleet Care Program', 'Development fixture only.',
        'loyalty', 'active', now() - interval '1 day', now() + interval '90 days',
        ARRAY['business']::text[], ARRAY['car','motorcycle']::text[], ARRAY['TEST-WASH-STD']::text[],
        ARRAY[$1::text], ARRAY[$2::integer], ARRAY['admin','partner','business']::text[],
        jsonb_build_object('testData', true), 1, 'TEST_SEED')
     ON CONFLICT (program_code) DO NOTHING
     RETURNING id, program_code, program_name, status`,
    [site.partner_id, site.branch_id],
    "SELECT id, program_code, program_name, status FROM loyalty_programs WHERE program_code = 'TEST-SA-001-BIZ-PROGRAM'",
    [],
    (row) => row.program_name === "TEST Fleet Care Program" && row.status === "active",
  );
  await ensureRelated(
    client,
    "TEST business program version",
    "SELECT id, program_id FROM loyalty_program_versions WHERE program_id = $1 AND version = 1",
    [businessProgram.id],
    `INSERT INTO loyalty_program_versions (program_id, version, status, snapshot, created_by)
     VALUES ($1, 1, 'active', jsonb_build_object('testData', true, 'programCode', 'TEST-SA-001-BIZ-PROGRAM'), 'TEST_SEED')
     RETURNING id, program_id`,
    [businessProgram.id],
    (row) => Number(row.program_id) === Number(businessProgram.id),
  );
  await ensureRelated(
    client,
    "TEST business program event",
    "SELECT id, program_id FROM loyalty_program_events WHERE program_id = $1 AND version = 1 AND event_type = 'test_seed_created'",
    [businessProgram.id],
    `INSERT INTO loyalty_program_events (program_id, version, event_type, actor_id, note)
     VALUES ($1, 1, 'test_seed_created', 'TEST_SEED', 'TEST fixture only')
     RETURNING id, program_id`,
    [businessProgram.id],
  );
  const businessPackage = await ensureRow(
    client,
    "TEST business package",
    `INSERT INTO service_packages
       (program_id, package_code, package_name, description, commerce_type, price, included_uses,
        valid_days, covered_vehicle_types, covered_modes, target_audience, sales_channels, benefits, status)
     VALUES
       ($1, 'TEST-SA-001-BIZ-PACKAGE', 'TEST Fleet 10-Wash Package', 'Development fixture only; no real payment gateway.',
        'wash_uses', 1490000, 10, 90, ARRAY['car','motorcycle']::text[],
        ARRAY['manual','self','automatic']::text[], ARRAY['business']::text[],
        ARRAY['admin','partner','business']::text[],
        jsonb_build_array(jsonb_build_object('benefitCode','TEST-WASH-STD','benefitName','TEST Standard Wash',
          'benefitType','service','quantity',10,'serviceCode','TEST-WASH-STD','value',149000)),
        'active')
     ON CONFLICT (package_code) DO NOTHING
     RETURNING id, program_id, package_code, package_name, status`,
    [businessProgram.id],
    "SELECT id, program_id, package_code, package_name, status FROM service_packages WHERE package_code = 'TEST-SA-001-BIZ-PACKAGE'",
    [],
    (row) => Number(row.program_id) === Number(businessProgram.id) &&
      row.package_name === "TEST Fleet 10-Wash Package" && row.status === "active",
  );
  await ensureRelated(
    client,
    "TEST business package branch eligibility",
    "SELECT id, package_id, branch_id FROM service_package_branches WHERE package_id = $1 AND branch_id = $2",
    [businessPackage.id, site.branch_id],
    `INSERT INTO service_package_branches (package_id, branch_id) VALUES ($1, $2)
     ON CONFLICT (package_id, branch_id) DO NOTHING RETURNING id, package_id, branch_id`,
    [businessPackage.id, site.branch_id],
    (row) => Number(row.package_id) === Number(businessPackage.id) &&
      Number(row.branch_id) === Number(site.branch_id),
  );
  const businessEntitlement = await ensureRow(
    client,
    "TEST business package entitlement",
    `INSERT INTO customer_package_entitlements
       (customer_id, business_id, vehicle_id, business_location_id, package_id, status, total_uses,
        remaining_uses, covered_vehicle_types, covered_modes, branch_ids, package_snapshot,
        valid_from, expires_at, issue_key, voucher_code)
     VALUES ($1, $2, $3, $4, $5, 'active', 10, 10, ARRAY['car','motorcycle']::text[],
        ARRAY['manual','self','automatic']::text[], ARRAY[$6::integer],
        jsonb_build_object('testData',true,'packageCode','TEST-SA-001-BIZ-PACKAGE'),
        now() - interval '1 day', now() + interval '89 days',
        'TEST-SA-001-BIZ-ISSUE', 'TEST-SA-001-BIZ-VOUCHER')
     ON CONFLICT (issue_key) DO NOTHING
     RETURNING id, customer_id, business_id, package_id, issue_key`,
    [businessDriver.id, business.id, vehicleOne.id, businessLocation.id, businessPackage.id, site.branch_id],
    "SELECT id, customer_id, business_id, package_id, issue_key FROM customer_package_entitlements WHERE issue_key = 'TEST-SA-001-BIZ-ISSUE'",
    [],
    (row) => Number(row.customer_id) === Number(businessDriver.id) &&
      Number(row.business_id) === Number(business.id) &&
      Number(row.package_id) === Number(businessPackage.id),
  );
  await ensureRow(
    client,
    "TEST business package issue ledger",
    `INSERT INTO package_ledger
       (entitlement_id, action, remaining_delta, reserved_delta, remaining_after, reserved_after,
        branch_id, idempotency_key, actor_id, reason)
     VALUES ($1, 'issued', 10, 0, 10, 0, $2, 'TEST-SA-001-BIZ-PACKAGE-ISSUE', 'TEST_SEED', 'TEST fixture only')
     ON CONFLICT (idempotency_key) DO NOTHING
     RETURNING id, entitlement_id, idempotency_key`,
    [businessEntitlement.id, site.branch_id],
    "SELECT id, entitlement_id, idempotency_key FROM package_ledger WHERE idempotency_key = 'TEST-SA-001-BIZ-PACKAGE-ISSUE'",
    [],
    (row) => Number(row.entitlement_id) === Number(businessEntitlement.id),
  );

  const entitlement = await ensureRow(
    client,
    "TEST customer package entitlement",
    `INSERT INTO customer_package_entitlements
       (customer_id, vehicle_id, package_id, status, total_uses, remaining_uses, covered_vehicle_types,
        covered_modes, branch_ids, package_snapshot, valid_from, expires_at, issue_key, voucher_code)
     VALUES ($1, $2, $3, 'active', 3, 2, ARRAY['car']::text[], ARRAY['manual']::text[],
        ARRAY[$4::integer], jsonb_build_object('testData',true,'packageCode','TEST-SA-001-PACKAGE'),
        now() - interval '1 day', now() + interval '89 days', 'TEST-SA-001-ISSUE', 'TEST-SA-001-VOUCHER')
     ON CONFLICT (issue_key) DO NOTHING
     RETURNING id, customer_id, package_id, issue_key`,
    [customer.id, vehicleOne.id, pkg.id, site.branch_id],
    "SELECT id, customer_id, package_id, issue_key FROM customer_package_entitlements WHERE issue_key = 'TEST-SA-001-ISSUE'",
    [],
    (row) => Number(row.customer_id) === Number(customer.id) && Number(row.package_id) === Number(pkg.id),
  );
  await ensureRow(
    client,
    "TEST package issue ledger",
    `INSERT INTO package_ledger
       (entitlement_id, action, remaining_delta, reserved_delta, remaining_after, reserved_after,
        branch_id, idempotency_key, actor_id, reason)
     VALUES ($1, 'issued', 3, 0, 3, 0, $2, 'TEST-SA-001-PACKAGE-ISSUE', 'TEST_SEED', 'TEST fixture only')
     ON CONFLICT (idempotency_key) DO NOTHING
     RETURNING id, entitlement_id, idempotency_key`,
    [entitlement.id, site.branch_id],
    "SELECT id, entitlement_id, idempotency_key FROM package_ledger WHERE idempotency_key = 'TEST-SA-001-PACKAGE-ISSUE'",
    [],
    (row) => Number(row.entitlement_id) === Number(entitlement.id),
  );

  const sale = await ensureRow(
    client,
    "TEST package sale",
    `INSERT INTO commercial_orders
       (public_id, order_type, status, customer_id, branch_id, package_id, package_entitlement_id,
        channel, currency, subtotal, discount_amount, total_amount, paid_amount, due_amount,
        refunded_amount, terms_snapshot, idempotency_key, created_by)
     VALUES ('TEST-SA-001-SALE', 'package', 'paid', $1, $2, $3, $4,
        'admin', 'VND', 249000, 0, 249000, 249000, 0, 0,
        jsonb_build_object('testData',true,'note','No external payment was made'),
        'TEST-SA-001-SALE', 'TEST_SEED')
     ON CONFLICT (public_id) DO NOTHING
     RETURNING id, public_id, order_type, customer_id, package_id`,
    [customer.id, site.branch_id, pkg.id, entitlement.id],
    "SELECT id, public_id, order_type, customer_id, package_id FROM commercial_orders WHERE public_id = 'TEST-SA-001-SALE'",
    [],
    (row) => Number(row.customer_id) === Number(customer.id) && Number(row.package_id) === Number(pkg.id) &&
      ["package", "package_sale"].includes(row.order_type),
  );
  if (sale.order_type === "package_sale") {
    await client.query(
      "UPDATE commercial_orders SET order_type = 'package' WHERE id = $1 AND public_id = 'TEST-SA-001-SALE' AND order_type = 'package_sale'",
      [sale.id],
    );
  }
  const saleLine = await ensureRelated(
    client,
    "TEST package sale line",
    "SELECT id, order_id FROM commercial_order_lines WHERE order_id = $1 AND title = 'TEST 3-Wash Package' ORDER BY id LIMIT 1",
    [sale.id],
    `INSERT INTO commercial_order_lines
       (order_id, line_type, package_id, title, quantity, unit_price, discount_amount, total_amount, paid_amount, snapshot)
     VALUES ($1, 'package', $2, 'TEST 3-Wash Package', 1, 249000, 0, 249000, 249000,
        jsonb_build_object('testData',true,'packageCode','TEST-SA-001-PACKAGE','benefits',jsonb_build_array('TEST-WASH-STD')))
     RETURNING id, order_id`,
    [sale.id, pkg.id],
    (row) => Number(row.order_id) === Number(sale.id),
  );
  const extraTestSaleLine = (await client.query(
    `SELECT id FROM commercial_order_lines
      WHERE order_id = $1 AND title = 'TEST 3-Wash Package'
      ORDER BY id OFFSET 1 LIMIT 1`,
    [sale.id],
  )).rows[0];
  if (extraTestSaleLine) {
    await client.query(
      `UPDATE commercial_order_lines
          SET line_type = 'service', package_id = NULL, service_code = 'TEST-WASH-STD',
              title = 'TEST Included Standard Wash', quantity = 1, unit_price = 0,
              discount_amount = 0, total_amount = 0, paid_amount = 0, refunded_amount = 0,
              snapshot = jsonb_build_object('testData',true,'includedByPackage','TEST-SA-001-PACKAGE')
        WHERE id = $1 AND order_id = $2 AND title = 'TEST 3-Wash Package'`,
      [extraTestSaleLine.id, sale.id],
    );
    result["TEST included package benefit line"] = "normalized";
  }
  const receipt = await ensureRow(
    client,
    "TEST payment receipt",
    `INSERT INTO payment_receipts (public_id, order_id, amount, payment_method, status, reference, verification_note, idempotency_key, created_by, verified_by, verified_at)
     VALUES ('TEST-SA-001-RECEIPT', $1, 249000, 'cash', 'verified', 'TEST-SA-001-REF',
        'TEST fixture only; no real payment', 'TEST-SA-001-RECEIPT', 'TEST_SEED', 'TEST_SEED', now())
     ON CONFLICT (public_id) DO NOTHING
     RETURNING id, order_id, public_id`,
    [sale.id],
    "SELECT id, order_id, public_id FROM payment_receipts WHERE public_id = 'TEST-SA-001-RECEIPT'",
    [],
    (row) => Number(row.order_id) === Number(sale.id),
  );
  await ensureRow(
    client,
    "TEST payment allocation",
    `INSERT INTO payment_allocations (payment_receipt_id, order_id, order_line_id, amount, idempotency_key)
     VALUES ($1, $2, $3, 249000, 'TEST-SA-001-ALLOCATION')
     ON CONFLICT (idempotency_key) DO NOTHING
     RETURNING id, order_id, payment_receipt_id`,
    [receipt.id, sale.id, saleLine.id],
    "SELECT id, order_id, payment_receipt_id FROM payment_allocations WHERE idempotency_key = 'TEST-SA-001-ALLOCATION'",
    [],
    (row) => Number(row.order_id) === Number(sale.id) && Number(row.payment_receipt_id) === Number(receipt.id),
  );
  await ensureRow(
    client,
    "TEST payment ledger",
    `INSERT INTO payment_ledger (order_id, payment_receipt_id, action, amount, idempotency_key, actor_id, details)
     VALUES ($1, $2, 'payment_verified', 249000, 'TEST-SA-001-PAYMENT-LEDGER', 'TEST_SEED',
        jsonb_build_object('testData',true,'mockOnly',true))
     ON CONFLICT (idempotency_key) DO NOTHING
     RETURNING id, order_id, payment_receipt_id`,
    [sale.id, receipt.id],
    "SELECT id, order_id, payment_receipt_id FROM payment_ledger WHERE idempotency_key = 'TEST-SA-001-PAYMENT-LEDGER'",
    [],
    (row) => Number(row.order_id) === Number(sale.id),
  );
  const refund = await ensureRow(
    client,
    "TEST refund request",
    `INSERT INTO refund_requests
       (public_id, order_id, payment_receipt_id, amount, status, reason, decision_note, idempotency_key, requested_by)
     VALUES ('TEST-SA-001-REFUND', $1, $2, 49000, 'requested',
        'TEST fixture refund request', 'Not processed; test only', 'TEST-SA-001-REFUND', 'TEST_SEED')
     ON CONFLICT (public_id) DO NOTHING
     RETURNING id, order_id, payment_receipt_id`,
    [sale.id, receipt.id],
    "SELECT id, order_id, payment_receipt_id FROM refund_requests WHERE public_id = 'TEST-SA-001-REFUND'",
    [],
    (row) => Number(row.order_id) === Number(sale.id),
  );
  await ensureRow(
    client,
    "TEST refund ledger",
    `INSERT INTO payment_ledger (order_id, payment_receipt_id, refund_request_id, action, amount, idempotency_key, actor_id, details)
     VALUES ($1, $2, $3, 'refund_requested', 49000, 'TEST-SA-001-REFUND-LEDGER', 'TEST_SEED',
        jsonb_build_object('testData',true,'mockOnly',true))
     ON CONFLICT (idempotency_key) DO NOTHING
     RETURNING id, order_id, refund_request_id`,
    [sale.id, receipt.id, refund.id],
    "SELECT id, order_id, refund_request_id FROM payment_ledger WHERE idempotency_key = 'TEST-SA-001-REFUND-LEDGER'",
    [],
    (row) => Number(row.order_id) === Number(sale.id) && Number(row.refund_request_id) === Number(refund.id),
  );

  const proposal = await ensureRelated(
    client,
    "TEST site proposal",
    "SELECT id, partner_id, location_name, province_id, status FROM franchise_location_proposals WHERE location_name = 'TEST Site Proposal One' ORDER BY created_at LIMIT 1",
    [],
    `INSERT INTO franchise_location_proposals
       (partner_id, location_name, address, google_maps_url, contact_name, contact_phone, contact_email,
        development_type, legal_entity_name, tax_code, business_registration_number, property_ownership,
        land_area_sqm, built_up_area_sqm, planned_bay_count, expected_daily_capacity,
        latitude, longitude, province_id, wash_model_id, planned_opening_date, status,
        proposal_notes, review_notes)
     VALUES ($1, 'TEST Site Proposal One', 'TEST development address',
        'https://maps.google.com/?q=10.7800,106.6900', 'TEST Site Contact', 'TEST-NO-PHONE',
        'test-site-001@example.invalid', 'franchise', 'TEST Site Company', 'TEST-TAX-001',
        'TEST-BIZ-001', 'leased', 1200, 450, 4, 80, 10.78, 106.69, $2, $3,
        current_date + 30, 'submitted', 'TEST fixture only', 'Awaiting review')
     RETURNING id, partner_id, location_name, province_id, status`,
    [site.partner_id, site.province_id, model?.id ?? null],
    (row) => row.partner_id === site.partner_id && row.province_id === site.province_id && row.status === "submitted",
  );
  const extraTestProposal = (await client.query(
    `SELECT id FROM franchise_location_proposals
      WHERE location_name = 'TEST Site Proposal One'
      ORDER BY created_at OFFSET 1 LIMIT 1`,
  )).rows[0];
  if (extraTestProposal) {
    await client.query(
      `UPDATE franchise_location_proposals
          SET location_name = 'TEST Site Proposal Two', status = 'needs_information',
              proposal_notes = 'TEST fixture only; second scenario demonstrates information-request workflow.',
              review_notes = 'TEST: upload a site plan to proceed.'
        WHERE id = $1 AND location_name = 'TEST Site Proposal One'`,
      [extraTestProposal.id],
    );
    result["TEST second proposal review scenario"] = "normalized";
  }
  await ensureRelated(
    client,
    "TEST development task",
    "SELECT id, proposal_id, code FROM site_development_tasks WHERE proposal_id = $1 AND task_type = 'development' AND code = 'TEST-SA-001-DUE-DILIGENCE'",
    [proposal.id],
    `INSERT INTO site_development_tasks (partner_id, proposal_id, task_type, code, title, description, status, priority, required, assigned_to_name, due_date, sort_order)
     VALUES ($1, $2, 'development', 'TEST-SA-001-DUE-DILIGENCE', 'TEST Due diligence review',
        'Development fixture only.', 'in_progress', 'normal', true, 'TEST Staff Fixture', current_date + 7, 1)
     RETURNING id, proposal_id, code`,
    [site.partner_id, proposal.id],
    (row) => row.proposal_id === proposal.id,
  );
  await ensureRelated(
    client,
    "TEST launch checklist task",
    "SELECT id, proposal_id, code FROM site_development_tasks WHERE proposal_id = $1 AND task_type = 'launch_checklist' AND code = 'TEST-SA-001-LAUNCH'",
    [proposal.id],
    `INSERT INTO site_development_tasks (partner_id, proposal_id, task_type, code, title, description, status, priority, required, assigned_to_name, due_date, sort_order)
     VALUES ($1, $2, 'launch_checklist', 'TEST-SA-001-LAUNCH', 'TEST Opening readiness',
        'Development fixture only.', 'not_started', 'high', true, 'TEST Staff Fixture', current_date + 30, 2)
     RETURNING id, proposal_id, code`,
    [site.partner_id, proposal.id],
    (row) => row.proposal_id === proposal.id,
  );
  await ensureRelated(
    client,
    "TEST proposal milestone",
    "SELECT id, proposal_id FROM franchise_location_milestones WHERE proposal_id = $1 AND name = 'TEST Site planning'",
    [proposal.id],
    `INSERT INTO franchise_location_milestones (proposal_id, name, planned_date, status, notes, updated_by)
     VALUES ($1, 'TEST Site planning', $2, 'in_progress',
        'TEST fixture only; map pin and selected wash model are recorded on proposal master.', $3)
     RETURNING id, proposal_id`,
    [proposal.id, FIXTURE_DATE, testActor.id],
    (row) => row.proposal_id === proposal.id,
  );

  const testLane = await ensureRow(
    client,
    "TEST ANPR lane",
    `INSERT INTO location_lanes (location_id, lane_code, lane_name, direction, status)
     VALUES ($1, 'TEST-IN', 'TEST Entry Lane', 'entry', 'active')
     ON CONFLICT (location_id, lane_code) DO NOTHING
     RETURNING id, location_id, lane_code, lane_name, status`,
    [site.location_id],
    "SELECT id, location_id, lane_code, lane_name, status FROM location_lanes WHERE location_id = $1 AND lane_code = 'TEST-IN'",
    [site.location_id],
    (row) => row.location_id === site.location_id && row.lane_code === "TEST-IN" &&
      row.lane_name === "TEST Entry Lane" && row.status === "active",
  );
  let acceptedEvent = null;
  let reviewEvent = null;
  {
    acceptedEvent = await ensureRow(
      client,
      "TEST accepted ANPR event",
      `INSERT INTO anpr_events (location_id, lane_id, source, external_event_id, raw_plate, normalized_plate, captured_at, processing_status, payload)
       VALUES ($1, $2, 'demo', 'TEST-SA-001-ANPR-ACCEPTED', 'TESTPLATE0001', 'TESTPLATE0001', now() - interval '2 hours', 'accepted',
          jsonb_build_object('adapterLabel','TEST fixture','demoOnly',true,'input',jsonb_build_object('fixture','TEST-SA-001')))
       ON CONFLICT (location_id, source, external_event_id) DO NOTHING
       RETURNING id, location_id, lane_id, external_event_id, processing_status`,
      [site.location_id, testLane.id],
      "SELECT id, location_id, lane_id, external_event_id, processing_status FROM anpr_events WHERE location_id = $1 AND source = 'demo' AND external_event_id = 'TEST-SA-001-ANPR-ACCEPTED'",
      [site.location_id],
      (row) => row.processing_status === "accepted" && (!row.lane_id || row.lane_id === testLane.id),
    );
    if (acceptedEvent.lane_id !== testLane.id) {
      await client.query(
        "UPDATE anpr_events SET lane_id = $1 WHERE id = $2 AND location_id = $3 AND source = 'demo' AND external_event_id = 'TEST-SA-001-ANPR-ACCEPTED'",
        [testLane.id, acceptedEvent.id, site.location_id],
      );
    }
    const acceptedResult = await ensureRelated(
      client,
      "TEST accepted recognition",
      "SELECT id, event_id, location_id FROM vehicle_recognition_results WHERE event_id = $1 AND location_id = $2 AND provider_code = 'TEST-FIXTURE'",
      [acceptedEvent.id, site.location_id],
      `INSERT INTO vehicle_recognition_results
         (event_id, location_id, provider_code, provider_label, recognized_plate, normalized_plate, confidence, candidate_vehicle_id, result_payload)
       VALUES ($1, $2, 'TEST-FIXTURE', 'TEST Development Plate Recognition', 'TESTPLATE0001', 'TESTPLATE0001', 99, $3,
          jsonb_build_object('demoOnly',true,'testData',true))
       RETURNING id, event_id, location_id`,
      [acceptedEvent.id, site.location_id, vehicleOne.id],
      (row) => row.event_id === acceptedEvent.id && row.location_id === site.location_id,
    );
    await ensureRelated(
      client,
      "TEST ANPR decision",
      "SELECT id, event_id, result_id FROM anpr_review_decisions WHERE event_id = $1",
      [acceptedEvent.id],
      `INSERT INTO anpr_review_decisions (event_id, result_id, location_id, decision, accepted_plate, reason, master_vehicle_id)
       VALUES ($1, $2, $3, 'accepted', 'TESTPLATE0001', 'TEST fixture review', $4)
       RETURNING id, event_id, result_id`,
      [acceptedEvent.id, acceptedResult.id, site.location_id, vehicleOne.id],
      (row) => row.result_id === acceptedResult.id,
    );
    reviewEvent = await ensureRow(
      client,
      "TEST pending ANPR event",
      `INSERT INTO anpr_events (location_id, lane_id, source, external_event_id, raw_plate, normalized_plate, captured_at, processing_status, payload)
       VALUES ($1, $2, 'demo', 'TEST-SA-001-ANPR-REVIEW', 'TESTPLATE0002', 'TESTPLATE0002', now(), 'review_required',
          jsonb_build_object('adapterLabel','TEST fixture','demoOnly',true,'input',jsonb_build_object('fixture','TEST-SA-001')))
       ON CONFLICT (location_id, source, external_event_id) DO NOTHING
       RETURNING id, location_id, lane_id, external_event_id, processing_status`,
      [site.location_id, testLane.id],
      "SELECT id, location_id, lane_id, external_event_id, processing_status FROM anpr_events WHERE location_id = $1 AND source = 'demo' AND external_event_id = 'TEST-SA-001-ANPR-REVIEW'",
      [site.location_id],
      (row) => row.processing_status === "review_required" && (!row.lane_id || row.lane_id === testLane.id),
    );
    if (reviewEvent.lane_id !== testLane.id) {
      await client.query(
        "UPDATE anpr_events SET lane_id = $1 WHERE id = $2 AND location_id = $3 AND source = 'demo' AND external_event_id = 'TEST-SA-001-ANPR-REVIEW'",
        [testLane.id, reviewEvent.id, site.location_id],
      );
    }
    await ensureRelated(
      client,
      "TEST pending recognition",
      "SELECT id, event_id FROM vehicle_recognition_results WHERE event_id = $1 AND provider_code = 'TEST-FIXTURE'",
      [reviewEvent.id],
      `INSERT INTO vehicle_recognition_results
         (event_id, location_id, provider_code, provider_label, recognized_plate, normalized_plate, confidence, candidate_vehicle_id, result_payload)
       VALUES ($1, $2, 'TEST-FIXTURE', 'TEST Development Plate Recognition', 'TESTPLATE0002', 'TESTPLATE0002', 72, $3,
          jsonb_build_object('demoOnly',true,'testData',true))
       RETURNING id, event_id`,
      [reviewEvent.id, site.location_id, vehicleTwo.id],
      (row) => row.event_id === reviewEvent.id,
    );
  }

  const completedVisit = await ensureRow(
    client,
    "TEST completed visit",
    `INSERT INTO wash_visits
       (public_id, branch_id, location_id, anpr_event_id, plate_number, detected_plate, confidence,
        lane, vehicle_type, customer_name, customer_kind, customer_id, vehicle_id, wash_mode,
        status, handover_confirmed, arrived_at, exited_at)
     VALUES ('TEST-SA-001-VISIT-DONE', $1, $2, $3, 'TESTPLATE0001', 'TESTPLATE0001', 99,
        'TEST-IN', 'car', 'TEST Customer One', 'customer', $4, $5, 'manual',
        'exited', true, now() - interval '2 hours', now() - interval '1 hour')
     ON CONFLICT (public_id) DO NOTHING
     RETURNING id, public_id, location_id, branch_id`,
    [site.branch_id, site.location_id, acceptedEvent?.id ?? null, customer.id, vehicleOne.id],
    "SELECT id, public_id, location_id, branch_id FROM wash_visits WHERE public_id = 'TEST-SA-001-VISIT-DONE'",
    [],
    (row) => row.location_id === site.location_id && Number(row.branch_id) === Number(site.branch_id),
  );
  if (acceptedEvent) {
    await client.query(
      "UPDATE wash_visits SET anpr_event_id = $1 WHERE id = $2 AND public_id = 'TEST-SA-001-VISIT-DONE' AND anpr_event_id IS NULL",
      [acceptedEvent.id, completedVisit.id],
    );
  }
  const washOrder = await ensureRow(
    client,
    "TEST wash order",
    `INSERT INTO wash_orders (public_id, visit_id, services, total_amount, payment_method, payment_status, confirmed_at)
     VALUES ('TEST-SA-001-WASH-ORDER', $1,
        jsonb_build_array(jsonb_build_object('id','TEST-WASH-STD','name','TEST Standard Wash','price',99000)),
        99000, 'cash', 'paid', now() - interval '90 minutes')
     ON CONFLICT (public_id) DO NOTHING
     RETURNING id, public_id, visit_id`,
    [completedVisit.id],
    "SELECT id, public_id, visit_id FROM wash_orders WHERE public_id = 'TEST-SA-001-WASH-ORDER'",
    [],
    (row) => Number(row.visit_id) === Number(completedVisit.id),
  );
  await ensureRow(
    client,
    "TEST package redemption ledger",
    `INSERT INTO package_ledger
       (entitlement_id, action, remaining_delta, reserved_delta, remaining_after, reserved_after,
        visit_id, branch_id, idempotency_key, actor_id, reason)
     VALUES ($1, 'redeemed', -1, 0, 2, 0, $2, $3, 'TEST-SA-001-PACKAGE-REDEMPTION',
        'TEST_SEED', 'TEST fixture redemption only')
     ON CONFLICT (idempotency_key) DO NOTHING
     RETURNING id, entitlement_id, visit_id`,
    [entitlement.id, completedVisit.id, site.branch_id],
    "SELECT id, entitlement_id, visit_id FROM package_ledger WHERE idempotency_key = 'TEST-SA-001-PACKAGE-REDEMPTION'",
    [],
    (row) => Number(row.entitlement_id) === Number(entitlement.id) && Number(row.visit_id) === Number(completedVisit.id),
  );

  for (const [previousStatus, nextStatus, action] of [
    [null, "waiting", "test_arrival"],
    ["waiting", "assigned", "test_assignment"],
    ["assigned", "washing", "test_wash_start"],
    ["washing", "quality", "test_qc"],
    ["quality", "ready", "test_ready"],
    ["ready", "exited", "test_handover"],
  ]) {
    await ensureRelated(
      client,
      `TEST visit history ${action}`,
      "SELECT id, visit_id FROM wash_visit_status_histories WHERE visit_id = $1 AND action = $2",
      [completedVisit.id, action],
      `INSERT INTO wash_visit_status_histories (visit_id, location_id, previous_status, next_status, action, reason)
       VALUES ($1, $2, $3, $4, $5, 'TEST fixture only') RETURNING id, visit_id`,
      [completedVisit.id, site.location_id, previousStatus, nextStatus, action],
      (row) => Number(row.visit_id) === Number(completedVisit.id),
    );
  }
  for (const [eventType, message] of [
    ["arrival", "TEST vehicle checked in."],
    ["wash_completed", "TEST wash completed."],
    ["handover", "TEST vehicle handed over."],
  ]) {
    await ensureRelated(
      client,
      `TEST visit event ${eventType}`,
      "SELECT id, visit_id FROM wash_visit_events WHERE visit_id = $1 AND event_type = $2 AND message = $3",
      [completedVisit.id, eventType, message],
      `INSERT INTO wash_visit_events (visit_id, event_type, message, actor_id) VALUES ($1, $2, $3, 'TEST_SEED') RETURNING id, visit_id`,
      [completedVisit.id, eventType, message],
      (row) => Number(row.visit_id) === Number(completedVisit.id),
    );
  }
  await ensureRelated(
    client,
    "TEST QC result",
    "SELECT id, visit_id FROM visit_quality_checks WHERE visit_id = $1 AND attempt_number = 1",
    [completedVisit.id],
    `INSERT INTO visit_quality_checks (visit_id, location_id, attempt_number, result, checklist, notes)
     VALUES ($1, $2, 1, 'pass', jsonb_build_array(jsonb_build_object('code','TEST-EXT','label','TEST exterior check','passed',true)),
        'TEST fixture only') RETURNING id, visit_id`,
    [completedVisit.id, site.location_id],
    (row) => Number(row.visit_id) === Number(completedVisit.id),
  );
  await ensureRelated(
    client,
    "TEST handover",
    "SELECT id, visit_id FROM visit_handovers WHERE visit_id = $1",
    [completedVisit.id],
    `INSERT INTO visit_handovers (visit_id, location_id, recipient_name, relationship, notes)
     VALUES ($1, $2, 'TEST Customer One', 'customer', 'TEST fixture only') RETURNING id, visit_id`,
    [completedVisit.id, site.location_id],
    (row) => Number(row.visit_id) === Number(completedVisit.id),
  );
  await ensureRelated(
    client,
    "TEST exit validation",
    "SELECT id, visit_id FROM visit_exit_validations WHERE visit_id = $1",
    [completedVisit.id],
    `INSERT INTO visit_exit_validations (visit_id, location_id, result, checked_plate, keys_returned, blockers)
     VALUES ($1, $2, 'released', 'TESTPLATE0001', true, '[]'::jsonb) RETURNING id, visit_id`,
    [completedVisit.id, site.location_id],
    (row) => Number(row.visit_id) === Number(completedVisit.id),
  );

  const queueVisit = await ensureRow(
    client,
    "TEST waiting visit",
    `INSERT INTO wash_visits
       (public_id, branch_id, location_id, plate_number, detected_plate, confidence, lane, vehicle_type,
        customer_name, customer_kind, customer_id, vehicle_id, wash_mode, status, arrived_at)
     VALUES ('TEST-SA-001-VISIT-QUEUE', $1, $2, 'TESTPLATE0002', 'TESTPLATE0002', 72,
        'TEST-IN', 'car', 'TEST Customer One', 'customer', $3, $4, 'manual', 'waiting', now())
     ON CONFLICT (public_id) DO NOTHING
     RETURNING id, public_id, location_id, branch_id`,
    [site.branch_id, site.location_id, customer.id, vehicleTwo.id],
    "SELECT id, public_id, location_id, branch_id FROM wash_visits WHERE public_id = 'TEST-SA-001-VISIT-QUEUE'",
    [],
    (row) => row.location_id === site.location_id && Number(row.branch_id) === Number(site.branch_id),
  );
  await ensureRelated(
    client,
    "TEST queue history",
    "SELECT id, visit_id FROM wash_visit_status_histories WHERE visit_id = $1 AND action = 'test_queue_arrival'",
    [queueVisit.id],
    `INSERT INTO wash_visit_status_histories (visit_id, location_id, previous_status, next_status, action, reason)
     VALUES ($1, $2, NULL, 'waiting', 'test_queue_arrival', 'TEST fixture only') RETURNING id, visit_id`,
    [queueVisit.id, site.location_id],
    (row) => Number(row.visit_id) === Number(queueVisit.id),
  );

  const box = await ensureRelated(
    client,
    "TEST wash bay",
    "SELECT id, branch_id, box_code FROM wash_boxes WHERE branch_id = $1 AND box_code = 'TEST-SA-001-BAY'",
    [site.branch_id],
    `INSERT INTO wash_boxes (box_code, branch_id, box_type, status)
     VALUES ('TEST-SA-001-BAY', $1, 'self_service', 'busy') RETURNING id, branch_id, box_code`,
    [site.branch_id],
    (row) => Number(row.branch_id) === Number(site.branch_id),
  );
  const session = await ensureRelated(
    client,
    "TEST active wash session",
    "SELECT id, box_id, plate_number FROM wash_sessions WHERE box_code = 'TEST-SA-001-BAY' AND plate_number = 'TESTPLATE0003'",
    [],
    `INSERT INTO wash_sessions
       (box_id, box_code, user_id, plate_number, status, current_mode, start_time, duration_seconds,
        total_amount, remaining_balance, pressure, water_temp, water_flow, chemical_level)
     VALUES ($1, 'TEST-SA-001-BAY', $2, 'TESTPLATE0003', 'active', 'self', now(),
        420, 15000, 25000, 45, 28, 8, 75) RETURNING id, box_id, plate_number`,
    [box.id, customer.id],
    (row) => Number(row.box_id) === Number(box.id) && row.plate_number === "TESTPLATE0003",
  );
  await client.query(
    "UPDATE wash_boxes SET current_session_id = $1, status = 'busy', current_mode = 'self' WHERE id = $2 AND box_code = 'TEST-SA-001-BAY'",
    [session.id, box.id],
  );

  const device = await ensureRow(
    client,
    "TEST simulated device",
    `INSERT INTO devices
       (branch_id, box_id, device_type, iot_topic, status, manufacturer, model, serial_number, firmware_version, configuration)
     VALUES ($1, $2, 'simulator', 'TEST/SA/001/DEVICE', 'offline', 'TEST Fixture', 'TEST Simulator',
        'TEST-SA-001-SERIAL', 'TEST-1.0', jsonb_build_object('demoOnly',true,'connected',false))
     ON CONFLICT (serial_number) WHERE serial_number IS NOT NULL DO NOTHING
     RETURNING id, branch_id, serial_number, status`,
    [site.branch_id, box.id],
    "SELECT id, branch_id, serial_number, status FROM devices WHERE serial_number = 'TEST-SA-001-SERIAL'",
    [],
    (row) => Number(row.branch_id) === Number(site.branch_id) && row.status === "offline",
  );
  await ensureRow(
    client,
    "TEST simulated device event",
    `INSERT INTO device_events (device_id, branch_id, event_type, severity, message, details, source, simulated, idempotency_key)
     VALUES ($1, $2, 'heartbeat_missing', 'warning', 'TEST simulated device is disconnected.',
        jsonb_build_object('testData',true,'demoOnly',true), 'seed', true, 'TEST-SA-001-DEVICE-EVENT')
     ON CONFLICT (idempotency_key) DO NOTHING
     RETURNING id, device_id, idempotency_key`,
    [device.id, site.branch_id],
    "SELECT id, device_id, idempotency_key FROM device_events WHERE idempotency_key = 'TEST-SA-001-DEVICE-EVENT'",
    [],
    (row) => Number(row.device_id) === Number(device.id),
  );
  await ensureRelated(
    client,
    "TEST scheduled maintenance",
    "SELECT id, device_id FROM device_maintenance WHERE device_id = $1 AND title = 'TEST Scheduled inspection'",
    [device.id],
    `INSERT INTO device_maintenance (device_id, branch_id, maintenance_type, title, description, status, scheduled_at, created_by)
     VALUES ($1, $2, 'preventive', 'TEST Scheduled inspection', 'TEST fixture only; no hardware action.',
        'scheduled', now() + interval '3 days', 'TEST_SEED') RETURNING id, device_id`,
    [device.id, site.branch_id],
    (row) => Number(row.device_id) === Number(device.id),
  );
  const incident = await ensureRow(
    client,
    "TEST device incident",
    `INSERT INTO incident_tickets
       (ticket_no, branch_id, partner_id, location_id, source_type, source_id, title, description,
        severity, status, reporter_id, sla_due_at)
     VALUES ('TEST-SA-001-INCIDENT', $1, $2, $3, 'device', 'TEST-SA-001-SERIAL',
        'TEST simulated device offline', 'Development fixture only; device is not connected.',
        'medium', 'open', $4, now() + interval '8 hours')
     ON CONFLICT (ticket_no) DO NOTHING
     RETURNING id, ticket_no, branch_id, reporter_id`,
    [site.branch_id, site.partner_id, site.location_id, testActor.id],
    "SELECT id, ticket_no, branch_id, reporter_id FROM incident_tickets WHERE ticket_no = 'TEST-SA-001-INCIDENT'",
    [],
    (row) => Number(row.branch_id) === Number(site.branch_id) && row.reporter_id === testActor.id,
  );

  const shift = await ensureRelated(
    client,
    "TEST closed cash shift",
    "SELECT id, branch_id, staff_user_id FROM operation_shifts WHERE branch_id = $1 AND staff_user_id = 'TEST-SA-001-STAFF'",
    [site.branch_id],
    `INSERT INTO operation_shifts
       (branch_id, staff_user_id, status, opening_cash, expected_cash, counted_cash, variance,
        opening_note, closing_note, opened_at, closed_at)
     VALUES ($1, 'TEST-SA-001-STAFF', 'closed', 500000, 599000, 599000, 0,
        'TEST fixture opening', 'TEST fixture closed with no variance', now() - interval '4 hours', now() - interval '1 hour')
     RETURNING id, branch_id, staff_user_id`,
    [site.branch_id],
    (row) => Number(row.branch_id) === Number(site.branch_id),
  );
  await ensureRow(
    client,
    "TEST branch transaction",
    `INSERT INTO branch_transactions
       (public_id, branch_id, shift_id, visit_id, order_id, customer_id, transaction_type,
        payment_method, amount, status, idempotency_key, actor_id, reason, reference)
     VALUES ('TEST-SA-001-BRANCH-TXN', $1, $2, $3, $4, $5, 'sale', 'cash', 99000,
        'recorded', 'TEST-SA-001-BRANCH-TXN', 'TEST_SEED', 'TEST fixture only', 'TEST-SA-001-WASH-ORDER')
     ON CONFLICT (public_id) DO NOTHING
     RETURNING id, branch_id, order_id`,
    [site.branch_id, shift.id, completedVisit.id, washOrder.id, customer.id],
    "SELECT id, branch_id, order_id FROM branch_transactions WHERE public_id = 'TEST-SA-001-BRANCH-TXN'",
    [],
    (row) => Number(row.branch_id) === Number(site.branch_id) && Number(row.order_id) === Number(washOrder.id),
  );
  await ensureRelated(
    client,
    "TEST daily settlement",
    "SELECT id, branch_id, business_date, payout_reference FROM daily_settlements WHERE branch_id = $1 AND business_date = $2",
    [site.branch_id, FIXTURE_DATE],
    `INSERT INTO daily_settlements
       (branch_id, business_date, platform_fee_percent, partner_share_percent, gross_collected, refunds,
        adjustments, receivables, net_collected, platform_fee, partner_share, payout_due, status, prepared_by,
        closed_at, paid_by, paid_at, payout_reference)
     VALUES ($1, $2, 10, 90, 99000, 0, 0, 0, 99000, 9900, 89100, 89100,
        'closed', 'TEST_SEED', now(), 'TEST_SEED', now(), 'TEST-SA-001-SETTLEMENT')
     RETURNING id, branch_id, business_date, payout_reference`,
    [site.branch_id, FIXTURE_DATE],
    (row) => row.payout_reference === "TEST-SA-001-SETTLEMENT",
  );

  await ensureRow(
    client,
    "TEST suspended payment provider",
    `INSERT INTO payment_providers (provider_code, provider_name, provider_type, environment, endpoint_url, notes, status)
     VALUES ('TEST-SA-001-PROVIDER', 'TEST Payment Provider (not connected)', 'wallet', 'sandbox', 'https://sandbox.invalid/TEST-SA-001',
        'TEST fixture only. No credentials or payment gateway are configured.', 'suspended')
     ON CONFLICT (provider_code) DO NOTHING
     RETURNING id, provider_code, provider_name, status`,
    [],
    "SELECT id, provider_code, provider_name, status FROM payment_providers WHERE provider_code = 'TEST-SA-001-PROVIDER'",
    [],
    (row) => row.provider_name === "TEST Payment Provider (not connected)" && row.status === "suspended",
  );
  const testProvider = (await client.query(
    "SELECT id FROM payment_providers WHERE provider_code = 'TEST-SA-001-PROVIDER'",
  )).rows[0];
  const testMethod = await ensureRow(
    client,
    "TEST suspended payment method",
    `INSERT INTO payment_methods (method_code, method_name, category, description, status)
     VALUES ('TEST-SA-001-METHOD', 'TEST Wallet (disabled)', 'wallet', 'Development fixture only; not a real payment method.', 'suspended')
     ON CONFLICT (method_code) DO NOTHING
     RETURNING id, method_code, method_name, status`,
    [],
    "SELECT id, method_code, method_name, status FROM payment_methods WHERE method_code = 'TEST-SA-001-METHOD'",
    [],
    (row) => row.method_name === "TEST Wallet (disabled)" && row.status === "suspended",
  );
  await ensureRelated(
    client,
    "TEST provider method mapping",
    "SELECT id, provider_id, method_id FROM payment_provider_methods WHERE provider_id = $1 AND method_id = $2",
    [testProvider.id, testMethod.id],
    `INSERT INTO payment_provider_methods (provider_id, method_id) VALUES ($1, $2)
     ON CONFLICT (provider_id, method_id) DO NOTHING RETURNING id, provider_id, method_id`,
    [testProvider.id, testMethod.id],
    (row) => row.provider_id === testProvider.id && row.method_id === testMethod.id,
  );
  await ensureRelated(
    client,
    "TEST partner payment setting",
    "SELECT id, partner_id, method_id FROM partner_payment_methods WHERE partner_id = $1 AND method_id = $2",
    [site.partner_id, testMethod.id],
    `INSERT INTO partner_payment_methods (partner_id, method_id, provider_id, enabled)
     VALUES ($1, $2, $3, false) ON CONFLICT (partner_id, method_id) DO NOTHING
     RETURNING id, partner_id, method_id`,
    [site.partner_id, testMethod.id, testProvider.id],
    (row) => row.partner_id === site.partner_id && row.method_id === testMethod.id,
  );
  await ensureRelated(
    client,
    "TEST site payment setting",
    "SELECT id, location_id, method_id FROM location_payment_methods WHERE location_id = $1 AND method_id = $2",
    [site.location_id, testMethod.id],
    `INSERT INTO location_payment_methods (location_id, method_id, enabled, merchant_reference, terminal_reference, updated_by)
     VALUES ($1, $2, false, 'TEST-NOT-CONNECTED', 'TEST-NO-TERMINAL', $3)
     ON CONFLICT (location_id, method_id) DO NOTHING RETURNING id, location_id, method_id`,
    [site.location_id, testMethod.id, testActor.id],
    (row) => row.location_id === site.location_id && row.method_id === testMethod.id,
  );

  await ensureRelated(
    client,
    "TEST audit entry",
    "SELECT id, user_id, entity_id FROM audit_logs WHERE module = 'test_data' AND entity_id = 'TEST-SA-001'",
    [],
    `INSERT INTO audit_logs (user_id, portal_type, partner_id, location_id, action, module, entity_type, entity_id, after_data)
     VALUES ($1, 'super_admin', $2, $3, 'seeded', 'test_data', 'test_fixture', 'TEST-SA-001',
        jsonb_build_object('testData',true,'fixture', $4::text,'purpose','development only'))
     RETURNING id, user_id, entity_id`,
    [testActor.id, site.partner_id, site.location_id, FIXTURE],
    (row) => row.user_id === testActor.id && row.entity_id === "TEST-SA-001",
  );

  await client.query("COMMIT");
  const fixtureCounts = (await client.query(
    `SELECT
       (SELECT count(*)::int FROM users WHERE phone LIKE 'TEST-SA-%') AS customers,
       (SELECT count(*)::int FROM vehicles WHERE plate_number LIKE 'TESTPLATE%') AS vehicles,
       (SELECT count(*)::int FROM vehicles WHERE plate_number LIKE 'TESTPLATE%' AND vehicle_type = 'motorcycle') AS motorcycles,
       (SELECT count(*)::int FROM customer_businesses WHERE tax_code LIKE 'TEST-%') AS businesses,
       (SELECT count(*)::int FROM customer_business_members m JOIN customer_businesses b ON b.id = m.business_id WHERE b.tax_code LIKE 'TEST-%' AND m.status = 'active') AS business_members,
       (SELECT count(*)::int FROM customer_business_vehicles v JOIN customer_businesses b ON b.id = v.business_id WHERE b.tax_code LIKE 'TEST-%' AND v.status = 'active') AS business_fleet,
       (SELECT count(*)::int FROM customer_package_entitlements WHERE issue_key = 'TEST-SA-001-BIZ-ISSUE') AS business_benefits,
       (SELECT count(*)::int FROM service_catalog_items WHERE code LIKE 'TEST-%') AS services,
       (SELECT count(*)::int FROM service_packages WHERE package_code LIKE 'TEST-SA-%') AS packages,
       (SELECT count(*)::int FROM wash_visits WHERE public_id LIKE 'TEST-SA-%') AS visits,
       (SELECT count(*)::int FROM commercial_orders WHERE public_id LIKE 'TEST-SA-%') AS sales,
       (SELECT count(*)::int FROM payment_receipts WHERE public_id LIKE 'TEST-SA-%') AS receipts,
       (SELECT count(*)::int FROM refund_requests WHERE public_id LIKE 'TEST-SA-%') AS refunds,
       (SELECT count(*)::int FROM devices WHERE serial_number LIKE 'TEST-SA-%') AS devices,
       (SELECT count(*)::int FROM incident_tickets WHERE ticket_no LIKE 'TEST-SA-%') AS incidents`,
  )).rows[0];
  const networkCounts = (await client.query(
    `SELECT
       (SELECT count(*)::int FROM provinces) AS provinces,
       (SELECT count(*)::int FROM partners) AS partners,
       (SELECT count(*)::int FROM locations) AS locations`,
  )).rows[0];

  console.log(JSON.stringify({
    target: "development",
    database: environment.database_name,
    reusedNetwork: networkCounts,
    results: result,
    counts: fixtureCounts,
    skippedForPendingMigrations: Object.entries(newConfigurationTables)
      .filter(([, available]) => !available)
      .map(([table]) => table),
    anprFixtureCreated: Boolean(reviewEvent),
    locationProposalCreated: Boolean(proposal),
    warning: "All added records are synthetic TEST data. Payment and hardware fixtures are explicitly disabled/simulated.",
  }, null, 2));
} catch (error) {
  await client.query("ROLLBACK").catch(() => undefined);
  console.error(error instanceof Error ? error.message : "Development seed failed.");
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
