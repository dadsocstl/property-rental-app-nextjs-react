// Demo-mode schema and sample rows for renter transparency (SQLite schema v14).

export const TRANSPARENCY_SCHEMA = `
CREATE TABLE IF NOT EXISTS data_sources (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  jurisdiction TEXT NOT NULL,
  kind TEXT NOT NULL,
  homepage_url TEXT NOT NULL,
  access_url TEXT,
  documentation_url TEXT,
  access_mode TEXT NOT NULL,
  live_fetch_verified INTEGER NOT NULL DEFAULT 0,
  last_verified_on TEXT,
  verification_notes TEXT,
  is_enabled INTEGER NOT NULL DEFAULT 0,
  config TEXT NOT NULL DEFAULT '{}',
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS management_entities (
  id TEXT PRIMARY KEY,
  legal_name TEXT NOT NULL,
  dba TEXT,
  entity_type TEXT NOT NULL DEFAULT 'llc',
  formation_state TEXT,
  sos_file_number TEXT,
  mailing_street TEXT,
  mailing_city TEXT,
  mailing_state TEXT,
  mailing_zip TEXT,
  claimed_org_id TEXT,
  notes TEXT,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS entity_aliases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_id TEXT NOT NULL,
  alias TEXT NOT NULL,
  alias_kind TEXT NOT NULL DEFAULT 'legal_name',
  notes TEXT,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS entity_property_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_id TEXT NOT NULL,
  property_id TEXT NOT NULL,
  org_id TEXT,
  match_status TEXT NOT NULL DEFAULT 'proposed',
  match_method TEXT NOT NULL,
  confidence REAL,
  evidence TEXT,
  reviewed_by TEXT,
  reviewed_at TEXT,
  created_by TEXT,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (entity_id, property_id)
);
CREATE TABLE IF NOT EXISTS public_record_imports (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL,
  org_id TEXT,
  imported_by TEXT,
  status TEXT NOT NULL DEFAULT 'running',
  record_count INTEGER NOT NULL DEFAULT 0,
  source_url TEXT,
  retrieved_at TEXT,
  content_sha256 TEXT,
  notes TEXT,
  error_message TEXT,
  is_sample INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT
);
CREATE TABLE IF NOT EXISTS code_violations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_id TEXT NOT NULL,
  import_id TEXT,
  entity_id TEXT,
  property_id TEXT,
  external_id TEXT NOT NULL,
  parcel_id TEXT,
  address TEXT,
  city TEXT,
  state TEXT,
  postal_code TEXT,
  owner_name_as_filed TEXT,
  violation_type TEXT,
  violation_item TEXT,
  severity TEXT,
  status TEXT,
  inspected_on TEXT,
  resolved_on TEXT,
  source_url TEXT,
  raw TEXT NOT NULL DEFAULT '{}',
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (source_id, external_id)
);
CREATE TABLE IF NOT EXISTS eviction_filings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_id TEXT NOT NULL,
  import_id TEXT,
  entity_id TEXT,
  property_id TEXT,
  geographic_only INTEGER NOT NULL DEFAULT 0,
  geography_level TEXT,
  geography_code TEXT,
  external_id TEXT NOT NULL,
  case_number TEXT,
  court TEXT,
  filing_type TEXT,
  plaintiff_name_as_filed TEXT,
  filing_date TEXT,
  disposition TEXT,
  address TEXT,
  source_url TEXT,
  raw TEXT NOT NULL DEFAULT '{}',
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (source_id, external_id)
);
CREATE TABLE IF NOT EXISTS scorecard_metrics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_id TEXT NOT NULL,
  metric_key TEXT NOT NULL,
  window_start TEXT NOT NULL,
  window_end TEXT NOT NULL,
  as_of TEXT NOT NULL,
  status TEXT NOT NULL,
  value_numeric REAL,
  value_label TEXT,
  unit TEXT,
  sample_size INTEGER NOT NULL DEFAULT 0,
  methodology TEXT NOT NULL,
  provenance TEXT NOT NULL DEFAULT '{}',
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (entity_id, metric_key, window_start, window_end)
);
CREATE TABLE IF NOT EXISTS scorecard_disputes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_id TEXT NOT NULL,
  metric_id INTEGER,
  org_id TEXT,
  filed_by TEXT NOT NULL,
  claim TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  response TEXT,
  responded_by TEXT,
  responded_at TEXT,
  is_public_response INTEGER NOT NULL DEFAULT 0,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS listing_fees (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id TEXT,
  property_id TEXT,
  unit_id INTEGER,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  refundable INTEGER NOT NULL DEFAULT 0,
  refund_policy TEXT,
  required INTEGER NOT NULL DEFAULT 1,
  applies_when TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS deposit_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id TEXT,
  lease_id INTEGER NOT NULL,
  tenant_id INTEGER,
  property_id TEXT,
  unit_id INTEGER,
  kind TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  occurred_on TEXT NOT NULL,
  notes TEXT,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_by TEXT
);
CREATE TABLE IF NOT EXISTS lease_scans (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  org_id TEXT,
  property_id TEXT,
  title TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT,
  storage_path TEXT NOT NULL,
  extracted_text TEXT,
  status TEXT NOT NULL DEFAULT 'uploaded',
  rules_version TEXT,
  llm_used INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  disclaimer_accepted_at TEXT,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS lease_scan_flags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scan_id TEXT NOT NULL,
  rule_id TEXT NOT NULL,
  severity TEXT NOT NULL,
  title TEXT NOT NULL,
  explanation TEXT NOT NULL,
  excerpt TEXT,
  clause_citation TEXT,
  source TEXT NOT NULL DEFAULT 'rules',
  char_start INTEGER,
  char_end INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

const SAMPLE_LEASE = `RESIDENTIAL LEASE AGREEMENT (SAMPLE — FICTIONAL)

Section 3. Term.
This Lease shall automatically renew for an additional period of one (1) year unless Tenant gives written notice of non-renewal at least sixty (60) days before the end of the term.

Section 7. Late Fees.
If rent is not paid by the fifth day of the month, Tenant shall pay a late fee of $200 or 15% of the monthly rent, whichever is greater.

Section 11. Maintenance.
Tenant shall be solely responsible for all repairs, including HVAC, roof, and structural items, and accepts the premises in as-is condition. Landlord shall not be responsible for habitability after move-in.

Section 18. Waivers.
Tenant waives the right to a jury trial and waives any warranty of habitability.

Section 21. Attorney Fees.
Landlord shall be entitled to recover reasonable attorney fees incurred in enforcing this Lease.

This sample is not a real lease and is not legal advice.
`;

export function seedTransparency(db) {
  const now = new Date().toISOString();
  const sourceCity = 'source-stl-city-es';
  const sourceCourt = 'source-mo-casenet';
  const maple = '00000000-0000-4000-8000-000000000001';
  const river = '00000000-0000-4000-8000-000000000002';

  db.run(
    `INSERT OR IGNORE INTO data_sources (id, code, name, jurisdiction, kind, homepage_url, access_url, documentation_url, access_mode, live_fetch_verified, last_verified_on, verification_notes, is_enabled, config, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, '2026-11-30', ?, 0, '{}', ?, ?)`,
    [
      sourceCity, 'stl_city_existing_structures',
      'City of St. Louis Building Inspections — Existing Structures',
      'City of St. Louis, MO', 'code_violation',
      'https://www.stlouis-mo.gov/data/datasets/dataset.cfm?id=11',
      'https://www.stlcitypermits.com/API/HCES/GetExistingStructureInspections',
      'https://stlcitypermits.com/system/apitest.aspx',
      'live_api',
      'Verified 2026-11-30. Demo catalog only; live fetch runs on the server in a connected deployment.',
      now, now,
    ]
  );
  db.run(
    `INSERT OR IGNORE INTO data_sources (id, code, name, jurisdiction, kind, homepage_url, documentation_url, access_mode, live_fetch_verified, last_verified_on, verification_notes, is_enabled, config, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'no_bulk_api', 0, '2026-11-30', ?, 0, '{}', ?, ?)`,
    [
      sourceCourt, 'mo_casenet', 'Missouri Case.net (public case search; no documented bulk API)',
      'Missouri state courts', 'eviction_filing',
      'https://www.courts.mo.gov/casenet', 'https://www.courts.mo.gov/casenet',
      'No documented bulk API. Demo catalog only.',
      now, now,
    ]
  );

  db.run(
    `INSERT OR IGNORE INTO management_entities (id, legal_name, dba, entity_type, formation_state, mailing_city, mailing_state, notes, is_sample, created_at, updated_at)
     VALUES (?, 'Sample Maple Court Management LLC', 'Maple Court Residences (sample)', 'property_manager', 'MO', 'St. Louis', 'MO', 'Synthetic sample entity. Not a real company.', 1, ?, ?)`,
    [maple, now, now]
  );
  db.run(
    `INSERT OR IGNORE INTO management_entities (id, legal_name, dba, entity_type, formation_state, mailing_city, mailing_state, notes, is_sample, created_at, updated_at)
     VALUES (?, 'Sample Riverbend Holdings LLC', 'Riverbend Flats (sample)', 'llc', 'MO', 'St. Louis', 'MO', 'Synthetic sample entity. Not a real company.', 1, ?, ?)`,
    [river, now, now]
  );
  db.run(`INSERT OR IGNORE INTO entity_aliases (entity_id, alias, alias_kind, is_sample) VALUES (?, 'Sample Maple Court Management LLC', 'legal_name', 1)`, [maple]);
  db.run(`INSERT OR IGNORE INTO entity_aliases (entity_id, alias, alias_kind, is_sample) VALUES (?, 'Sample Riverbend Holdings LLC', 'legal_name', 1)`, [river]);

  const firstProperty = db.exec('SELECT id FROM properties ORDER BY created_at LIMIT 1')?.[0]?.values?.[0]?.[0] ?? 'seed-1';
  db.run(
    `INSERT OR IGNORE INTO entity_property_links (entity_id, property_id, match_status, match_method, evidence, is_sample, created_at, updated_at)
     VALUES (?, ?, 'confirmed', 'sample_seed', 'Seeded sample link for the demo listing. Not a real ownership record.', 1, ?, ?)`,
    [maple, firstProperty, now, now]
  );

  db.run(
    `INSERT OR IGNORE INTO code_violations (source_id, entity_id, external_id, address, city, state, postal_code, owner_name_as_filed, violation_type, violation_item, severity, status, inspected_on, source_url, raw, is_sample)
     VALUES (?, ?, 'sample-violation-001', '100 Sample Maple Ave (fictional)', 'St. Louis', 'MO', '63118', 'Sample Riverbend Holdings LLC', 'Sample — Exterior maintenance', 'Sample — Peeling paint on a fictional porch', 'Minor', 'Open (sample)', '2026-08-15', 'https://www.stlouis-mo.gov/data/datasets/dataset.cfm?id=11', '{"fictional":true}', 1)`,
    [sourceCity, river]
  );
  db.run(
    `INSERT OR IGNORE INTO eviction_filings (source_id, entity_id, geographic_only, external_id, case_number, court, filing_type, plaintiff_name_as_filed, filing_date, disposition, address, source_url, raw, is_sample)
     VALUES (?, ?, 0, 'sample-filing-001', 'SAMPLE-2026-0001', 'Sample court (fictional)', 'Rent and possession (sample)', 'Sample Riverbend Holdings LLC', '2026-05-02', 'Dismissed (sample)', '100 Sample Maple Ave (fictional)', 'https://www.courts.mo.gov/casenet', '{"fictional":true}', 1)`,
    [sourceCourt, river]
  );

  const metrics = [
    [maple, 'code_violations', 'no_data', null, 'No data', 0, 'Sample seed: no imported municipal records.'],
    [maple, 'eviction_filings', 'no_data', null, 'No data', 0, 'Sample seed: no case-level filings.'],
    [maple, 'maintenance_response', 'no_data', null, 'No data', 0, 'Sample seed: no completed in-app tickets attributed yet.'],
    [maple, 'deposit_return', 'no_data', null, 'No data', 0, 'Sample seed: no deposit ledger events attributed yet.'],
    [river, 'code_violations', 'ok', 1, '1 recorded violation(s)', 1, 'Sample seed: one fictional municipal record.'],
    [river, 'eviction_filings', 'ok', 1, '1 case-level filing(s)', 1, 'Sample seed: one fictional case-level record.'],
  ];
  for (const [entity, key, status, value, label, sample, method] of metrics) {
    db.run(
      `INSERT OR IGNORE INTO scorecard_metrics (entity_id, metric_key, window_start, window_end, as_of, status, value_numeric, value_label, unit, sample_size, methodology, provenance, is_sample)
       VALUES (?, ?, '2025-11-30', '2026-11-30', '2026-11-30', ?, ?, ?, ?, ?, ?, '{"seed":true}', 1)`,
      [entity, key, status, value, label, status === 'ok' ? 'count' : null, sample, method]
    );
  }

  const fees = [
    ['Valet trash', 'monthly_mandatory', 2500, 0, 'Mandatory monthly add-on (sample)', 1],
    ['Tech fee', 'monthly_mandatory', 1500, 0, 'Mandatory monthly add-on (sample)', 2],
    ['Pet rent', 'monthly_conditional', 3500, 0, 'If the household has a pet', 3],
    ['Security deposit', 'one_time', 150000, 1, 'Refundable at end of lease, less lawful deductions (sample policy)', 4],
    ['Application fee', 'one_time', 5000, 0, 'Not refundable after the application is processed (sample policy)', 5],
    ['Admin fee', 'one_time', 15000, 0, 'One-time community/admin fee (sample)', 6],
  ];
  for (const [name, category, amount, refundable, policy, sort] of fees) {
    db.run(
      `INSERT INTO listing_fees (property_id, name, category, amount_cents, refundable, refund_policy, required, applies_when, sort_order, is_active, is_sample)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, 1, 1)`,
      [firstProperty, name, category, amount, refundable, policy, category === 'monthly_conditional' ? 'If the household has a pet' : null, sort]
    );
  }

  const scanId = 'seed-lease-scan-1';
  db.run(
    `INSERT OR IGNORE INTO lease_scans (id, user_id, title, file_name, mime_type, size_bytes, storage_path, extracted_text, status, rules_version, llm_used, disclaimer_accepted_at, is_sample, created_at, updated_at)
     VALUES (?, 'seed-renter', 'Sample residential lease (fictional)', 'sample-lease.txt', 'application/pdf', ?, 'sample/seed-lease-scan-1/sample-lease.txt', ?, 'scanned', '2026.11.1', 0, ?, 1, ?, ?)`,
    [scanId, SAMPLE_LEASE.length, SAMPLE_LEASE, now, now, now]
  );
  const flags = [
    ['auto_renewal', 'high', 'Automatic renewal', 'This language may renew the lease automatically unless the renter gives notice by a deadline.', 'This Lease shall automatically renew for an additional period of one (1) year', 'Section 3. Term'],
    ['excessive_late_fee', 'high', 'Late fee that may be high relative to rent', 'The late fee is described as a large flat amount or 10% or more of rent.', 'a late fee of $200 or 15% of the monthly rent', 'Section 7. Late Fees'],
    ['maintenance_shift', 'high', 'Non-standard maintenance liability', 'This clause may push major repairs onto the renter, or ask the renter to accept the home “as is.”', 'Tenant shall be solely responsible for all repairs, including HVAC, roof, and structural items', 'Section 11. Maintenance'],
    ['waived_rights', 'high', 'Waiver of legal rights', 'The lease may ask the renter to give up a jury trial or habitability protections.', 'Tenant waives the right to a jury trial and waives any warranty of habitability.', 'Section 18. Waivers'],
  ];
  for (const [rule, severity, title, explanation, excerpt, citation] of flags) {
    db.run(
      `INSERT INTO lease_scan_flags (scan_id, rule_id, severity, title, explanation, excerpt, clause_citation, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'rules')`,
      [scanId, rule, severity, title, explanation, excerpt, citation]
    );
  }
}
