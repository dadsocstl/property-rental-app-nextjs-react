import initSqlJs from 'sql.js';
import { DEMO_DATA } from '@/lib/dev';
import seedProperties from '@/properties.json';
import { sampleLookup } from '@/lib/property-data/samples.js';
import { migrateApplicationsReviews } from '@/lib/sqlite-apps';
import { TRANSPARENCY_SCHEMA, seedTransparency } from '@/lib/sqlite-transparency';

// The in-browser SQLite database backs demo mode only (NEXT_PUBLIC_DEMO_DATA). Live deployments use Supabase
// Postgres through the server (lib/server/pg.js); this module is never loaded there.
const IDB_NAME = 'property-rental-sql';
const IDB_STORE = 'snapshots';
const IDB_KEY = 'main';
const SCHEMA_VERSION = 16;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  username TEXT NOT NULL,
  image TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS properties (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  description TEXT,
  street TEXT,
  city TEXT,
  state TEXT,
  zipcode TEXT,
  beds INTEGER NOT NULL,
  baths REAL NOT NULL,
  square_feet INTEGER NOT NULL,
  amenities TEXT NOT NULL DEFAULT '[]',
  rate_nightly REAL,
  rate_weekly REAL,
  rate_monthly REAL,
  seller_name TEXT,
  seller_email TEXT,
  seller_phone TEXT,
  images TEXT NOT NULL DEFAULT '[]',
  is_featured INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS properties_owner_idx ON properties(owner);
CREATE INDEX IF NOT EXISTS properties_created_idx ON properties(created_at);
CREATE TABLE IF NOT EXISTS bookmarks (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, property_id)
);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  sender TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  property TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  body TEXT,
  read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_recipient_idx ON messages(recipient, read);
CREATE TABLE IF NOT EXISTS session (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL
);
`;

function openIdb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(IDB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(IDB_STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readSnapshot() {
  const idb = await openIdb();
  return new Promise((resolve, reject) => {
    const request = idb.transaction(IDB_STORE).objectStore(IDB_STORE).get(IDB_KEY);
    request.onsuccess = () => resolve(request.result ?? null);
    request.onerror = () => reject(request.error);
  });
}

async function writeSnapshot(bytes) {
  const idb = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(bytes, IDB_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function seedImagePath(image) {
  return /^(https?:|data:|\/)/.test(image) ? image : `/images/properties/${image}`;
}

function seed(db) {
  const now = new Date().toISOString();
  const owners = [...new Set(seedProperties.map((p) => String(p.owner)))];

  for (const owner of owners) {
    db.run(
      'INSERT INTO users (id, email, username, image, created_at, updated_at) VALUES (?, ?, ?, NULL, ?, ?)',
      [`seed-host-${owner}`, `host${owner}@propertyrental.example`, `Host ${owner}`, now, now]
    );
  }

  seedProperties.forEach((p, index) => {
    db.run(
      `INSERT INTO properties (id, owner, name, type, description, street, city, state, zipcode,
        beds, baths, square_feet, amenities, rate_nightly, rate_weekly, rate_monthly,
        seller_name, seller_email, seller_phone, images, is_featured, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        `seed-${index + 1}`,
        `seed-host-${p.owner}`,
        p.name,
        p.type,
        p.description ?? null,
        p.location?.street ?? null,
        p.location?.city ?? null,
        p.location?.state ?? null,
        p.location?.zipcode ?? null,
        p.beds,
        p.baths,
        p.square_feet,
        JSON.stringify(p.amenities ?? []),
        p.rates?.nightly ?? null,
        p.rates?.weekly ?? null,
        p.rates?.monthly ?? null,
        p.seller_info?.name ?? null,
        p.seller_info?.email ?? null,
        p.seller_info?.phone ?? null,
        JSON.stringify((p.images ?? []).map(seedImagePath)),
        p.is_featured ? 1 : 0,
        p.createdAt ?? now,
        p.updatedAt ?? now,
      ]
    );
  });
}

const DEMO_MESSAGES = [
  {
    body: 'Hi! Is this place available for the first two weeks of March? We are a family of four.',
    phone: '555-201-4410',
    read: 0,
    hoursAgo: 3,
  },
  {
    body: 'Are pets allowed? I have a small, very well-behaved dog.',
    phone: null,
    read: 0,
    hoursAgo: 26,
  },
  {
    body: 'Thanks for the quick reply earlier. Could we schedule a viewing this weekend?',
    phone: '555-201-4410',
    read: 1,
    hoursAgo: 72,
  },
];

// Hard-coded demo data so the dev accounts in lib/dev.js land on populated pages.
function seedDemo(db) {
  const now = Date.now();
  const iso = (hoursAgo = 0) => new Date(now - hoursAgo * 3600_000).toISOString();
  const hostId = 'seed-host-1';
  const renterId = 'seed-renter';

  db.run(
    'INSERT OR IGNORE INTO users (id, email, username, image, created_at, updated_at) VALUES (?, ?, ?, NULL, ?, ?)',
    [renterId, 'riley@propertyrental.example', 'Riley Renter', iso(), iso()]
  );

  const ids = seedProperties.map((p, index) => ({ id: `seed-${index + 1}`, owner: String(p.owner) }));
  const hostListings = ids.filter((p) => p.owner === '1').map((p) => p.id);
  const otherListings = ids.filter((p) => p.owner !== '1').map((p) => p.id);

  DEMO_MESSAGES.forEach((message, index) => {
    const property = hostListings[index % hostListings.length];
    if (!property) return;
    db.run(
      `INSERT OR IGNORE INTO messages (id, sender, recipient, property, name, email, phone, body, read, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        `seed-message-${index + 1}`,
        renterId,
        hostId,
        property,
        'Riley Renter',
        'riley@propertyrental.example',
        message.phone,
        message.body,
        message.read,
        iso(message.hoursAgo),
        iso(message.hoursAgo),
      ]
    );
  });

  for (const userId of [hostId, renterId]) {
    otherListings.slice(0, 3).forEach((property) => {
      db.run('INSERT OR IGNORE INTO bookmarks (user_id, property_id, created_at) VALUES (?, ?, ?)', [
        userId,
        property,
        iso(),
      ]);
    });
  }
}

// Property-management tables modelled on clawnify/OpenProperty. Money is stored in integer
// cents, and charge status is derived from payments at read time so it can never drift.
const MANAGEMENT_SCHEMA = `
CREATE TABLE IF NOT EXISTS units (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  bedrooms REAL NOT NULL DEFAULT 1,
  bathrooms REAL NOT NULL DEFAULT 1,
  sqft INTEGER,
  market_rent_cents INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'vacant',
  notes TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS units_property_idx ON units(property_id);
CREATE TABLE IF NOT EXISTS tenants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  emergency_contact TEXT,
  employer TEXT,
  monthly_income_cents INTEGER,
  notes TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS leases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  unit_id INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  tenant_id INTEGER REFERENCES tenants(id) ON DELETE SET NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  rent_cents INTEGER NOT NULL DEFAULT 0,
  deposit_cents INTEGER NOT NULL DEFAULT 0,
  due_day INTEGER NOT NULL DEFAULT 1,
  late_fee_cents INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  notes TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS leases_unit_idx ON leases(unit_id, status);
CREATE TABLE IF NOT EXISTS rent_charges (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lease_id INTEGER NOT NULL REFERENCES leases(id) ON DELETE CASCADE,
  period TEXT NOT NULL,
  due_date TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  waived INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS rent_charges_lease_period_idx ON rent_charges(lease_id, period);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  charge_id INTEGER NOT NULL REFERENCES rent_charges(id) ON DELETE CASCADE,
  paid_on TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  method TEXT NOT NULL DEFAULT 'ach',
  reference TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS payments_charge_idx ON payments(charge_id);
CREATE TABLE IF NOT EXISTS vendors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general',
  phone TEXT,
  email TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS work_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
  tenant_id INTEGER REFERENCES tenants(id) ON DELETE SET NULL,
  vendor_id INTEGER REFERENCES vendors(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT,
  priority TEXT NOT NULL DEFAULT 'normal',
  status TEXT NOT NULL DEFAULT 'open',
  cost_cents INTEGER,
  completed_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS work_orders_status_idx ON work_orders(status);
CREATE TABLE IF NOT EXISTS applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  employer TEXT,
  monthly_income_cents INTEGER,
  desired_move_in TEXT,
  status TEXT NOT NULL DEFAULT 'new',
  tenant_id INTEGER REFERENCES tenants(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TEXT NOT NULL
);
`;

const pad = (n) => String(n).padStart(2, '0');
const ymd = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const monthOffset = (offset) => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth() + offset, 1);
};

const DEMO_TENANTS = [
  ['Maya', 'Okafor', 'Northside Clinic', 9800],
  ['Daniel', 'Reyes', 'Harbor Logistics', 8200],
  ['Priya', 'Natarajan', 'Self-employed', 11500],
  ['Tom', 'Becker', 'City Schools', 6400],
  ['Lena', 'Hoffmann', 'Brightline Studio', 7900],
  ['Marcus', 'Bell', 'Union Rail', 7100],
  ['Sofia', 'Marin', 'Pinecrest Bank', 10200],
  ['Jonah', 'Park', 'Freelance', 5600],
  ['Ruth', 'Adeyemi', 'County Hospital', 9300],
];

function seedManagement(db) {
  const now = new Date().toISOString();
  const today = new Date();
  const listings = db.exec(
    "SELECT id, type, beds, baths, square_feet, rate_monthly, rate_weekly, rate_nightly FROM properties WHERE id LIKE 'seed-%' ORDER BY created_at"
  )[0];
  if (!listings) return;

  const unitIds = [];
  for (const [id, type, beds, baths, sqft, monthly, weekly, nightly] of listings.values) {
    const base = monthly ?? (weekly ? weekly * 4.3 : nightly ? nightly * 30 : 2000);
    const rent = Math.round(base / 25) * 25;
    const names = type === 'Apartment' || type === 'Condo' ? ['Unit A', 'Unit B'] : ['Main residence'];
    names.forEach((name, i) => {
      const unitRent = names.length > 1 ? Math.round((rent * (i ? 0.85 : 1)) / 25) * 25 : rent;
      db.run(
        `INSERT INTO units (property_id, name, bedrooms, bathrooms, sqft, market_rent_cents, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'vacant', ?)`,
        [id, name, beds, baths, names.length > 1 ? Math.round(sqft * 0.55) : sqft, unitRent * 100, now]
      );
      unitIds.push({ id: db.exec('SELECT last_insert_rowid()')[0].values[0][0], rent: unitRent });
    });
  }

  const tenantIds = DEMO_TENANTS.map(([first, last, employer, income]) => {
    db.run(
      `INSERT INTO tenants (first_name, last_name, email, phone, employer, monthly_income_cents, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        first,
        last,
        `${first}.${last}@example.com`.toLowerCase(),
        `555-01${pad(DEMO_TENANTS.findIndex((t) => t[0] === first) + 10)}`,
        employer,
        income * 100,
        now,
      ]
    );
    return db.exec('SELECT last_insert_rowid()')[0].values[0][0];
  });

  // Leave the last few units vacant/turnover so occupancy and applications have something to show.
  const leased = unitIds.slice(0, tenantIds.length);
  leased.forEach((unit, i) => {
    const start = monthOffset(-(4 + i * 2));
    const end = i === 1 ? new Date(today.getFullYear(), today.getMonth() + 1, 15) : monthOffset(12 - i);
    db.run(
      `INSERT INTO leases (unit_id, tenant_id, start_date, end_date, rent_cents, deposit_cents, due_day, late_fee_cents, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, 7500, 'active', ?)`,
      [unit.id, tenantIds[i], ymd(start), ymd(end), unit.rent * 100, unit.rent * 100, now]
    );
    const leaseId = db.exec('SELECT last_insert_rowid()')[0].values[0][0];
    db.run("UPDATE units SET status = 'occupied' WHERE id = ?", [unit.id]);

    for (let offset = -2; offset <= 0; offset++) {
      const month = monthOffset(offset);
      const period = `${month.getFullYear()}-${pad(month.getMonth() + 1)}`;
      db.run(
        'INSERT INTO rent_charges (lease_id, period, due_date, amount_cents, created_at) VALUES (?, ?, ?, ?, ?)',
        [leaseId, period, ymd(month), unit.rent * 100, now]
      );
      const chargeId = db.exec('SELECT last_insert_rowid()')[0].values[0][0];
      // Current month: some paid, one partial, a few still owing. Past months: paid, except one tenant in arrears.
      let paid = unit.rent * 100;
      if (offset === 0) paid = i % 3 === 0 ? 0 : i === 4 ? Math.round(paid / 2) : paid;
      if (offset === -1 && i === 6) paid = 0;
      if (paid > 0) {
        db.run(
          'INSERT INTO payments (charge_id, paid_on, amount_cents, method, reference, created_at) VALUES (?, ?, ?, ?, ?, ?)',
          [chargeId, ymd(new Date(month.getFullYear(), month.getMonth(), 2 + (i % 4))), paid, i % 2 ? 'check' : 'ach', i % 2 ? `CHK-${1040 + i}` : null, now]
        );
      }
    }
  });
  if (unitIds.length > leased.length) {
    db.run("UPDATE units SET status = 'turnover' WHERE id = ?", [unitIds[unitIds.length - 1].id]);
  }

  const vendors = [
    ['Rapid Rooter Plumbing', 'plumber', '555-0300'],
    ['Volt Electric Co.', 'electrician', '555-0301'],
    ['Coolbreeze HVAC', 'hvac', '555-0302'],
    ['Handy Hank', 'handyman', '555-0303'],
  ].map(([name, category, phone]) => {
    db.run('INSERT INTO vendors (name, category, phone, created_at) VALUES (?, ?, ?, ?)', [name, category, phone, now]);
    return db.exec('SELECT last_insert_rowid()')[0].values[0][0];
  });

  [
    ['Kitchen sink leaking under cabinet', 'urgent', 'assigned', 0, 0],
    ['Furnace makes a grinding noise', 'high', 'in_progress', 2, 2],
    ['Bedroom outlet not working', 'normal', 'open', 3, null],
    ['Repaint hallway before move-in', 'low', 'open', leased.length, 3],
    ['Replace bathroom fan', 'normal', 'completed', 5, 3],
  ].forEach(([title, priority, status, unitIndex, vendorIndex]) => {
    const unit = unitIds[unitIndex] ?? unitIds[0];
    db.run(
      `INSERT INTO work_orders (unit_id, tenant_id, vendor_id, title, priority, status, cost_cents, completed_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        unit.id,
        tenantIds[unitIndex] ?? null,
        vendorIndex === null ? null : vendors[vendorIndex],
        title,
        priority,
        status,
        status === 'completed' ? 18500 : null,
        status === 'completed' ? now : null,
        now,
      ]
    );
  });

  const vacant = unitIds.slice(leased.length);
  [
    ['Ava', 'Lindqvist', 'Coastal Design', 8800, 'new'],
    ['Omar', 'Haddad', 'Metro Transit', 6900, 'screening'],
    ['Grace', 'Liu', 'Riverside Labs', 12000, 'approved'],
  ].forEach(([first, last, employer, income, status], i) => {
    db.run(
      `INSERT INTO applications (unit_id, first_name, last_name, email, employer, monthly_income_cents, desired_move_in, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        vacant[i % Math.max(vacant.length, 1)]?.id ?? null,
        first,
        last,
        `${first}.${last}@example.com`.toLowerCase(),
        employer,
        income * 100,
        ymd(monthOffset(1)),
        status,
        now,
      ]
    );
  });
}

// Links the "Riley Renter" dev account to a real lease so the renter dashboard has data to pay.
function seedRenterDemo(db) {
  const email = 'riley@propertyrental.example';
  if (db.exec('SELECT 1 FROM tenants WHERE lower(email) = ?', [email])[0]) return;
  const unit = db.exec(
    `SELECT u.id, u.market_rent_cents FROM units u
     WHERE NOT EXISTS (SELECT 1 FROM leases l WHERE l.unit_id = u.id AND l.status = 'active')
     ORDER BY u.id LIMIT 1`
  )[0]?.values[0];
  if (!unit) return;
  const [unitId, rentCents] = unit;
  const now = new Date().toISOString();

  db.run(
    `INSERT INTO tenants (first_name, last_name, email, phone, employer, monthly_income_cents, created_at)
     VALUES ('Riley', 'Renter', ?, '555-0190', 'Lakeshore Design', 780000, ?)`,
    [email, now]
  );
  const tenantId = db.exec('SELECT last_insert_rowid()')[0].values[0][0];
  db.run(
    `INSERT INTO leases (unit_id, tenant_id, start_date, end_date, rent_cents, deposit_cents, due_day, late_fee_cents, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, 7500, 'active', ?)`,
    [unitId, tenantId, ymd(monthOffset(-5)), ymd(monthOffset(7)), rentCents, rentCents, now]
  );
  const leaseId = db.exec('SELECT last_insert_rowid()')[0].values[0][0];
  db.run("UPDATE units SET status = 'occupied' WHERE id = ?", [unitId]);

  // Two months back paid in full, last month half paid, this month still owing.
  [-2, -1, 0].forEach((offset) => {
    const month = monthOffset(offset);
    const period = `${month.getFullYear()}-${pad(month.getMonth() + 1)}`;
    db.run('INSERT INTO rent_charges (lease_id, period, due_date, amount_cents, created_at) VALUES (?, ?, ?, ?, ?)', [
      leaseId,
      period,
      ymd(month),
      rentCents,
      now,
    ]);
    const chargeId = db.exec('SELECT last_insert_rowid()')[0].values[0][0];
    const paid = offset === -2 ? rentCents : offset === -1 ? Math.round(rentCents / 2) : 0;
    if (paid > 0) {
      db.run('INSERT INTO payments (charge_id, paid_on, amount_cents, method, reference, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
        chargeId,
        ymd(new Date(month.getFullYear(), month.getMonth(), 3)),
        paid,
        'ach',
        null,
        now,
      ]);
    }
  });
}

const TICKET_SCHEMA = `
CREATE TABLE IF NOT EXISTS work_order_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  work_order_id INTEGER NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
  author_role TEXT NOT NULL DEFAULT 'system',
  author_name TEXT,
  kind TEXT NOT NULL DEFAULT 'comment',
  body TEXT,
  internal INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS work_order_events_order_idx ON work_order_events(work_order_id);
`;

/** Adds the per-ticket activity log and visit scheduling, and backfills a history for existing tickets. */
function migrateTickets(db) {
  db.exec(TICKET_SCHEMA);
  const columns = db.exec('PRAGMA table_info(work_orders)')[0]?.values.map((col) => col[1]) ?? [];
  if (!columns.includes('scheduled_for')) db.exec('ALTER TABLE work_orders ADD COLUMN scheduled_for TEXT');

  const orders = db.exec(
    `SELECT w.id, w.title, w.status, w.tenant_id, w.created_at, w.completed_at, v.name
     FROM work_orders w LEFT JOIN vendors v ON v.id = w.vendor_id`
  )[0]?.values ?? [];
  const after = (iso, hours) => new Date(new Date(iso).getTime() + hours * 3_600_000).toISOString();
  const log = (orderId, role, name, kind, body, createdAt, internal = 0) =>
    db.run(
      `INSERT INTO work_order_events (work_order_id, author_role, author_name, kind, body, internal, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [orderId, role, name, kind, body, internal, createdAt]
    );

  orders.forEach(([id, title, status, tenantId, createdAt, completedAt, vendorName]) => {
    log(id, tenantId ? 'renter' : 'landlord', tenantId ? 'Tenant' : 'Management', 'created', 'Ticket submitted', createdAt);
    if (vendorName && status !== 'open') {
      log(id, 'landlord', 'Management', 'assigned', `Assigned to ${vendorName}`, after(createdAt, 3));
    }
    if (status === 'in_progress') {
      log(id, 'landlord', 'Management', 'status', 'Status changed to in progress', after(createdAt, 20));
    }
    if (status === 'completed') {
      log(id, 'landlord', 'Management', 'status', 'Status changed to completed', completedAt ?? after(createdAt, 48));
    }
    if (title === 'Bathroom faucet drips constantly') {
      log(id, 'landlord', 'Management', 'comment', 'Thanks for flagging this. Our plumber will stop by this week to replace the cartridge.', after(createdAt, 4));
      log(id, 'renter', 'Tenant', 'comment', 'Great, I am home most afternoons.', after(createdAt, 6));
      log(id, 'landlord', 'Management', 'comment', 'Parts quote approved; vendor has a 2-hour window booked.', after(createdAt, 8), 1);
    }
  });
}

function seedRenterWorkOrders(db) {
  const row = db.exec(
    `SELECT t.id, l.unit_id FROM tenants t JOIN leases l ON l.tenant_id = t.id AND l.status = 'active'
     WHERE lower(t.email) = 'riley@propertyrental.example' LIMIT 1`
  )[0]?.values[0];
  if (!row) return;
  const [tenantId, unitId] = row;
  const vendorId = db.exec('SELECT id FROM vendors ORDER BY id LIMIT 1')[0]?.values[0][0] ?? null;
  const daysAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
  [
    ['Bathroom faucet drips constantly', 'Started last week; the cold tap will not fully shut off.', 'normal', 'in_progress', vendorId, null, 4],
    ['Smoke detector chirping in hallway', 'Low-battery chirp every minute.', 'high', 'completed', vendorId, daysAgo(10), 14],
    ['Front door lock sticks', 'Key needs jiggling to turn.', 'low', 'open', null, null, 1],
  ].forEach(([title, description, priority, status, vendor, completedAt, age]) => {
    db.run(
      `INSERT INTO work_orders (unit_id, tenant_id, vendor_id, title, description, priority, status, completed_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [unitId, tenantId, vendor, title, description, priority, status, completedAt, daysAgo(age)]
    );
  });
}

/** Adds listing publication state and the date a unit last changed status (used for days-vacant). */
function migrateListings(db) {
  const columnsOf = (table) => db.exec(`PRAGMA table_info(${table})`)[0]?.values.map((col) => col[1]) ?? [];
  if (!columnsOf('properties').includes('listing_status')) {
    db.exec("ALTER TABLE properties ADD COLUMN listing_status TEXT NOT NULL DEFAULT 'published'");
  }
  if (!columnsOf('units').includes('status_changed_at')) {
    db.exec('ALTER TABLE units ADD COLUMN status_changed_at TEXT');
  }
  db.exec('UPDATE units SET status_changed_at = created_at WHERE status_changed_at IS NULL');

  // Give the seeded vacancies believable, differing ages so the vacancy report has something to rank.
  const vacancies = db.exec("SELECT id FROM units WHERE status IN ('vacant', 'turnover') ORDER BY id")[0]?.values ?? [];
  vacancies.forEach(([id], index) => {
    const daysAgo = [47, 21, 9, 33, 14, 62][index % 6];
    db.run('UPDATE units SET status_changed_at = ? WHERE id = ?', [
      new Date(Date.now() - daysAgo * 86_400_000).toISOString(),
      id,
    ]);
  });

  db.run(
    `UPDATE properties SET listing_status = 'draft'
     WHERE id = (SELECT id FROM properties WHERE is_featured = 0 AND owner = 'seed-host-1' ORDER BY created_at LIMIT 1)`
  );
}

const CRM_SCHEMA = `
CREATE TABLE IF NOT EXISTS crm_leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  source TEXT NOT NULL DEFAULT 'website',
  stage TEXT NOT NULL DEFAULT 'new',
  unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
  budget_cents INTEGER,
  desired_move_in TEXT,
  notes TEXT,
  follow_up_on TEXT,
  last_contacted_at TEXT,
  verification_status TEXT NOT NULL DEFAULT 'unverified',
  verification_method TEXT,
  verification_json TEXT,
  verified_at TEXT,
  application_id INTEGER REFERENCES applications(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS crm_leads_stage_idx ON crm_leads(stage);
CREATE TABLE IF NOT EXISTS crm_activities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id INTEGER NOT NULL REFERENCES crm_leads(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'note',
  body TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS crm_activities_lead_idx ON crm_activities(lead_id);
`;

/** Adds the leads pipeline and its activity timeline, with a handful of prospects to work from. */
function migrateCrm(db) {
  db.exec(CRM_SCHEMA);
  if (db.exec('SELECT COUNT(*) FROM crm_leads')[0].values[0][0] > 0) return;

  const units = db.exec("SELECT id FROM units WHERE status IN ('vacant', 'turnover') ORDER BY id")[0]?.values ?? [];
  const unitAt = (i) => (units.length ? units[i % units.length][0] : null);
  const ago = (days, hours = 0) => new Date(Date.now() - days * 86_400_000 - hours * 3_600_000).toISOString();
  const inDays = (days) => ymd(new Date(Date.now() + days * 86_400_000));

  // [first, last, email, phone, source, stage, budget, followUpDays, createdDaysAgo, [[kind, body, daysAgo]]]
  const leads = [
    ['Mei', 'Tanaka', 'mei.tanaka@example.com', '555-0141', 'website', 'new', 2400, 0, 1, [['note', 'Enquired through the listing contact form about a 2 bedroom.', 1]]],
    ['Jonah', 'Whitfield', 'jonah.whitfield@example.com', '555-0152', 'referral', 'contacted', 3100, 2, 5, [
      ['note', 'Referred by a current tenant. Relocating for work in March.', 5],
      ['call', 'Left a voicemail and sent the availability sheet.', 3],
    ]],
    ['Priya', 'Raman', 'priya.raman@example.com', '555-0163', 'website', 'tour', 2750, -1, 9, [
      ['call', 'Confirmed interest in a pet-friendly unit.', 8],
      ['tour', 'Tour booked for Saturday 10:30.', 4],
    ]],
    ['Dmitri', 'Volkov', 'dmitri.volkov@example.com', '555-0174', 'walk-in', 'applied', 3500, 3, 14, [
      ['tour', 'Toured the unit with his partner. Wants to move quickly.', 11],
      ['note', 'Application received; awaiting identity check.', 6],
    ]],
    ['Sofia', 'Marin', 'sofia.marin@example.com', '555-0185', 'listing site', 'contacted', 1900, 5, 7, [['email', 'Sent the studio floor plan and pricing.', 6]]],
    ['Callum', 'Reid', 'callum.reid@example.com', '555-0196', 'website', 'lost', 1600, null, 21, [
      ['call', 'Budget is below our lowest rent.', 18],
      ['note', 'Closed as lost: budget mismatch.', 18],
    ]],
  ];

  leads.forEach(([first, last, email, phone, source, stage, budget, followUp, created, activities], i) => {
    db.run(
      `INSERT INTO crm_leads (first_name, last_name, email, phone, source, stage, unit_id, budget_cents, desired_move_in, follow_up_on, last_contacted_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        first, last, email, phone, source, stage, unitAt(i), budget * 100, inDays(30 + i * 7),
        followUp === null ? null : inDays(followUp),
        activities.length ? ago(activities[activities.length - 1][2]) : null,
        ago(created),
      ]
    );
    const leadId = db.exec('SELECT last_insert_rowid()')[0].values[0][0];
    activities.forEach(([kind, body, days]) =>
      db.run('INSERT INTO crm_activities (lead_id, kind, body, created_at) VALUES (?, ?, ?, ?)', [leadId, kind, body, ago(days)])
    );
  });
}

const APPLICATION_VERIFICATION_COLUMNS = [
  ['submitted_by', 'TEXT'],
  ['idv_status', "TEXT NOT NULL DEFAULT 'not_started'"],
  ['idv_json', 'TEXT'],
  ['idv_checked_at', 'TEXT'],
  ['income_status', "TEXT NOT NULL DEFAULT 'not_started'"],
  ['income_verified_cents', 'INTEGER'],
  ['income_json', 'TEXT'],
  ['income_checked_at', 'TEXT'],
  ['decision_note', 'TEXT'],
  ['decided_at', 'TEXT'],
];

/** Lets an application carry who submitted it, the Plaid identity and income results, and the landlord's decision. */
function migrateApplications(db) {
  const existing = db.exec('PRAGMA table_info(applications)')[0]?.values.map((col) => col[1]) ?? [];
  APPLICATION_VERIFICATION_COLUMNS.forEach(([name, type]) => {
    if (!existing.includes(name)) db.exec(`ALTER TABLE applications ADD COLUMN ${name} ${type}`);
  });
  db.exec('CREATE INDEX IF NOT EXISTS applications_submitted_idx ON applications(submitted_by)');
}

/** Matches the live Postgres naming: the accounts table is `profiles`, and tenants can be linked to an account. */
function migrateProfiles(db) {
  db.exec('ALTER TABLE users RENAME TO profiles');
  const tenantColumns = db.exec('PRAGMA table_info(tenants)')[0]?.values.map((col) => col[1]) ?? [];
  if (!tenantColumns.includes('user_id')) {
    db.exec('ALTER TABLE tenants ADD COLUMN user_id TEXT REFERENCES profiles(id) ON DELETE SET NULL');
  }
}


const DOCUMENT_SCHEMA = `
CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  tags TEXT NOT NULL DEFAULT '[]',
  property_id TEXT,
  unit_id INTEGER,
  lease_id INTEGER,
  work_order_id INTEGER,
  payment_id INTEGER,
  project_id TEXT,
  milestone_id TEXT,
  storage_path TEXT,
  mime_type TEXT,
  size_bytes INTEGER,
  sha256 TEXT,
  current_version INTEGER NOT NULL DEFAULT 0,
  vendor_name TEXT,
  amount_cents INTEGER,
  receipt_date TEXT,
  tax_category TEXT,
  payment_method TEXT,
  expires_on TEXT,
  deleted_at TEXT,
  deleted_by TEXT,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS documents_owner_idx ON documents(owner_user_id, created_at);
CREATE INDEX IF NOT EXISTS documents_category_idx ON documents(category, created_at);
CREATE TABLE IF NOT EXISTS document_versions (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  storage_path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  original_filename TEXT,
  uploaded_by TEXT NOT NULL REFERENCES profiles(id),
  file_data TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (document_id, version)
);
CREATE TABLE IF NOT EXISTS document_shares (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  grantee_user_id TEXT REFERENCES profiles(id) ON DELETE CASCADE,
  grantee_role TEXT,
  can_write INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL REFERENCES profiles(id),
  created_at TEXT NOT NULL
);
`;

/** Clearly labeled sample documents (metadata + a tiny public sample PDF). */
function seedDocuments(db) {
  if (db.exec('SELECT COUNT(*) FROM documents')[0].values[0][0] > 0) return;
  const now = new Date();
  const iso = (daysAgo = 0) => new Date(now.getTime() - daysAgo * 86400_000).toISOString();
  const ymd = (days) => new Date(now.getTime() + days * 86400_000).toISOString().slice(0, 10);
  const hostId = 'seed-host-1';
  const renterId = 'seed-renter';
  const contractorId = 'seed-contractor';

  const profileCols = db.exec('PRAGMA table_info(profiles)')[0]?.values.map((col) => col[1]) ?? [];
  const table = profileCols.length ? 'profiles' : 'users';
  db.run(
    `INSERT OR IGNORE INTO ${table} (id, email, username, image, created_at, updated_at${profileCols.includes('role') || table === 'users' ? ', role' : ''}) VALUES (?, ?, ?, NULL, ?, ?, 'contractor')`,
    [contractorId, 'alex@propertyrental.example', 'Alex Contractor', iso(30), iso(30)]
  );
  try {
    db.run("UPDATE profiles SET role = 'contractor' WHERE id = ?", [contractorId]);
  } catch {}

  // Relinked to the sample kitchen escrow project by seedEscrow (schema v13).
  const projectId = '11111111-1111-4111-8111-111111111111';

  const lease = db.exec(
    `SELECT l.id, l.unit_id, u.property_id FROM leases l
     JOIN units u ON u.id = l.unit_id
     JOIN tenants t ON t.id = l.tenant_id
     WHERE lower(t.email) = 'riley@propertyrental.example' AND l.status = 'active' LIMIT 1`
  )[0]?.values?.[0];
  const [leaseId, unitId, propertyId] = lease ?? [null, null, null];

  const samplePath = '/samples/sample-document.pdf';
  const sampleSha = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
  const sampleMime = 'application/pdf';
  const sampleSize = 651;

  const rows = [
    {
      id: 'seed-doc-lease',
      owner: hostId,
      category: 'lease',
      title: 'Sample — Residential lease (Riley Renter)',
      tags: ['sample', 'lease'],
      propertyId, unitId, leaseId,
      expires: ymd(200),
    },
    {
      id: 'seed-doc-receipt',
      owner: renterId,
      category: 'receipt',
      title: 'Sample — Hardware store receipt',
      tags: ['sample', 'receipt'],
      propertyId, unitId, leaseId,
      vendor: 'River City Hardware',
      amount: 4825,
      receiptDate: ymd(-18),
      tax: 'supplies',
      method: 'card',
    },
    {
      id: 'seed-doc-coi',
      owner: hostId,
      category: 'insurance_coi',
      title: 'Sample — Contractor certificate of insurance',
      tags: ['sample', 'insurance'],
      propertyId,
      projectId,
      expires: ymd(21),
    },
    {
      id: 'seed-doc-w9',
      owner: hostId,
      category: 'w9',
      title: 'Sample — Vendor W-9',
      tags: ['sample', 'tax'],
    },
    {
      id: 'seed-doc-notice',
      owner: hostId,
      category: 'notice',
      title: 'Sample — Entry notice',
      tags: ['sample', 'notice'],
      propertyId, unitId, leaseId,
    },
    {
      id: 'seed-doc-contract',
      owner: contractorId,
      category: 'contract',
      title: 'Sample — Kitchen renovation agreement',
      tags: ['sample', 'contract'],
      propertyId,
      projectId,
    },
    {
      id: 'seed-doc-waiver',
      owner: contractorId,
      category: 'lien_waiver',
      title: 'Sample — Conditional lien waiver (rough-in)',
      tags: ['sample', 'lien-waiver'],
      propertyId,
      projectId,
    },
  ];

  for (const row of rows) {
    db.run(
      `INSERT OR IGNORE INTO documents (
         id, owner_user_id, category, title, tags, property_id, unit_id, lease_id, project_id,
         storage_path, mime_type, size_bytes, sha256, current_version, vendor_name, amount_cents,
         receipt_date, tax_category, payment_method, expires_on, is_sample, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      [
        row.id, row.owner, row.category, row.title, JSON.stringify(row.tags),
        row.propertyId ?? null, row.unitId ?? null, row.leaseId ?? null, row.projectId ?? null,
        samplePath, sampleMime, sampleSize, sampleSha,
        row.vendor ?? null, row.amount ?? null, row.receiptDate ?? null, row.tax ?? null,
        row.method ?? null, row.expires ?? null, iso(12), iso(12),
      ]
    );
    db.run(
      `INSERT OR IGNORE INTO document_versions (
         id, document_id, version, storage_path, mime_type, size_bytes, sha256, original_filename, uploaded_by, created_at
       ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?)`,
      [
        `${row.id}-v1`, row.id, samplePath, sampleMime, sampleSize, sampleSha,
        'sample-document.pdf', row.owner, iso(12),
      ]
    );
  }

  db.run(
    `INSERT OR IGNORE INTO document_shares (id, document_id, grantee_user_id, grantee_role, can_write, created_by, created_at)
     VALUES (?, ?, ?, NULL, 0, ?, ?)`,
    ['seed-share-lease-riley', 'seed-doc-lease', renterId, hostId, iso(10)]
  );
}

const TS = "(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))";
const ESCROW_SCHEMA = `
CREATE TABLE IF NOT EXISTS contractors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  parent_id INTEGER REFERENCES contractors(id) ON DELETE SET NULL,
  kind TEXT NOT NULL DEFAULT 'general' CHECK (kind IN ('general', 'sub')),
  company_name TEXT NOT NULL,
  contact_name TEXT,
  email TEXT COLLATE NOCASE,
  phone TEXT,
  trade TEXT NOT NULL DEFAULT 'general',
  license_number TEXT,
  license_state TEXT,
  coi_expires_on TEXT,
  w9_status TEXT NOT NULL DEFAULT 'missing' CHECK (w9_status IN ('missing', 'requested', 'received')),
  stripe_account_id TEXT UNIQUE,
  payouts_enabled INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'active', 'inactive')),
  created_at TEXT NOT NULL DEFAULT ${TS},
  updated_at TEXT NOT NULL DEFAULT ${TS}
);
CREATE UNIQUE INDEX IF NOT EXISTS contractors_email_key ON contractors(lower(email)) WHERE email IS NOT NULL;
CREATE TABLE IF NOT EXISTS escrow_projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE RESTRICT,
  unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
  gc_contractor_id INTEGER REFERENCES contractors(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'renovation',
  scope TEXT,
  contract_cents INTEGER NOT NULL CHECK (contract_cents > 0),
  retainage_bps INTEGER NOT NULL DEFAULT 1000 CHECK (retainage_bps BETWEEN 0 AND 2000),
  funding_mode TEXT NOT NULL DEFAULT 'per_milestone',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'on_hold', 'completed', 'cancelled')),
  starts_on TEXT,
  target_completion_on TEXT,
  substantial_completion_on TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT ${TS},
  updated_at TEXT NOT NULL DEFAULT ${TS}
);
CREATE TABLE IF NOT EXISTS project_members (
  project_id INTEGER NOT NULL REFERENCES escrow_projects(id) ON DELETE CASCADE,
  contractor_id INTEGER NOT NULL REFERENCES contractors(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('gc', 'sub', 'inspector')),
  created_at TEXT NOT NULL DEFAULT ${TS},
  PRIMARY KEY (project_id, contractor_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS project_members_one_gc ON project_members(project_id) WHERE role = 'gc';
CREATE TABLE IF NOT EXISTS milestones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES escrow_projects(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 1,
  title TEXT NOT NULL,
  description TEXT,
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  retainage_bps INTEGER,
  due_on TEXT,
  assignee_contractor_id INTEGER REFERENCES contractors(id) ON DELETE SET NULL,
  requires_photos INTEGER NOT NULL DEFAULT 1,
  requires_inspection INTEGER NOT NULL DEFAULT 0,
  requires_lien_waiver INTEGER NOT NULL DEFAULT 1,
  requires_inspector_approval INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'submitted', 'approved', 'disputed', 'released', 'cancelled')),
  approved_at TEXT,
  approved_by TEXT,
  inspector_approved_at TEXT,
  inspector_approved_by TEXT,
  released_at TEXT,
  created_at TEXT NOT NULL DEFAULT ${TS},
  updated_at TEXT NOT NULL DEFAULT ${TS}
);
CREATE INDEX IF NOT EXISTS milestones_project_idx ON milestones(project_id, position);
CREATE TABLE IF NOT EXISTS milestone_splits (
  milestone_id INTEGER NOT NULL REFERENCES milestones(id) ON DELETE CASCADE,
  contractor_id INTEGER NOT NULL REFERENCES contractors(id) ON DELETE RESTRICT,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  created_at TEXT NOT NULL DEFAULT ${TS},
  PRIMARY KEY (milestone_id, contractor_id)
);
CREATE TABLE IF NOT EXISTS milestone_submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  milestone_id INTEGER NOT NULL REFERENCES milestones(id) ON DELETE CASCADE,
  contractor_id INTEGER NOT NULL REFERENCES contractors(id) ON DELETE RESTRICT,
  submitted_by TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'superseded')),
  decided_by TEXT,
  decided_at TEXT,
  decision_note TEXT,
  created_at TEXT NOT NULL DEFAULT ${TS}
);
CREATE TABLE IF NOT EXISTS milestone_evidence (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  submission_id INTEGER NOT NULL REFERENCES milestone_submissions(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  label TEXT NOT NULL,
  document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
  url TEXT,
  uploaded_by TEXT,
  created_at TEXT NOT NULL DEFAULT ${TS}
);
CREATE TABLE IF NOT EXISTS change_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES escrow_projects(id) ON DELETE CASCADE,
  milestone_id INTEGER REFERENCES milestones(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  reason TEXT,
  amount_delta_cents INTEGER NOT NULL,
  days_delta INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'approved', 'rejected')),
  requested_by_contractor_id INTEGER REFERENCES contractors(id) ON DELETE SET NULL,
  requested_by TEXT,
  decided_by TEXT,
  decided_at TEXT,
  created_at TEXT NOT NULL DEFAULT ${TS}
);
CREATE TABLE IF NOT EXISTS lien_waivers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES escrow_projects(id) ON DELETE CASCADE,
  milestone_id INTEGER REFERENCES milestones(id) ON DELETE SET NULL,
  contractor_id INTEGER NOT NULL REFERENCES contractors(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL CHECK (kind IN ('conditional', 'unconditional')),
  scope TEXT NOT NULL DEFAULT 'progress',
  through_amount_cents INTEGER NOT NULL CHECK (through_amount_cents >= 0),
  signed_on TEXT NOT NULL,
  document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
  recorded_by TEXT,
  created_at TEXT NOT NULL DEFAULT ${TS}
);
CREATE TABLE IF NOT EXISTS disputes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES escrow_projects(id) ON DELETE CASCADE,
  milestone_id INTEGER REFERENCES milestones(id) ON DELETE SET NULL,
  opened_by TEXT,
  opened_by_role TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'withdrawn')),
  resolution TEXT,
  resolved_by TEXT,
  resolved_at TEXT,
  created_at TEXT NOT NULL DEFAULT ${TS}
);
CREATE UNIQUE INDEX IF NOT EXISTS disputes_one_open ON disputes(milestone_id) WHERE status = 'open';
CREATE TABLE IF NOT EXISTS dispute_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dispute_id INTEGER NOT NULL REFERENCES disputes(id) ON DELETE CASCADE,
  author TEXT,
  author_role TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT ${TS}
);
CREATE TABLE IF NOT EXISTS escrow_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES escrow_projects(id) ON DELETE RESTRICT,
  milestone_id INTEGER REFERENCES milestones(id) ON DELETE RESTRICT,
  contractor_id INTEGER REFERENCES contractors(id) ON DELETE RESTRICT,
  entry_type TEXT NOT NULL,
  debit_account TEXT NOT NULL,
  credit_account TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  memo TEXT,
  method TEXT NOT NULL DEFAULT 'manual',
  stripe_object_id TEXT,
  idempotency_key TEXT UNIQUE,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT ${TS},
  CHECK (
    (entry_type = 'funded' AND debit_account = 'escrow_clearing' AND credit_account = 'owner_funding')
    OR (entry_type = 'held' AND debit_account = 'escrow_held' AND credit_account = 'escrow_clearing')
    OR (entry_type = 'released' AND debit_account = 'contractor_payout' AND credit_account = 'escrow_held')
    OR (entry_type = 'retained' AND debit_account = 'retainage_held' AND credit_account = 'escrow_held')
    OR (entry_type = 'retainage_released' AND debit_account = 'contractor_payout' AND credit_account = 'retainage_held')
    OR (entry_type = 'refunded' AND debit_account = 'owner_funding' AND credit_account IN ('escrow_held', 'escrow_clearing'))
    OR (entry_type = 'reversed' AND debit_account = 'escrow_held' AND credit_account = 'contractor_payout')
  )
);
CREATE INDEX IF NOT EXISTS escrow_ledger_project_idx ON escrow_ledger(project_id, created_at);
CREATE TRIGGER IF NOT EXISTS escrow_ledger_no_update BEFORE UPDATE ON escrow_ledger
BEGIN SELECT RAISE(ABORT, 'The escrow ledger is append-only'); END;
CREATE TRIGGER IF NOT EXISTS escrow_ledger_no_delete BEFORE DELETE ON escrow_ledger
BEGIN SELECT RAISE(ABORT, 'The escrow ledger is append-only'); END;
`;

/**
 * Sample milestone-payment data (all names say "Sample"; no money moves in demo mode): a kitchen turnover
 * mid-way (one milestone released, one submitted with a pass-through split to the electrician), a roof
 * replacement with a disputed milestone and a proposed change order, and a draft repaint.
 */
function seedEscrow(db) {
  // The documents step (v12) shipped a placeholder project_members table keyed by user; replace it.
  const pmCols = db.exec('PRAGMA table_info(project_members)')[0]?.values.map((col) => col[1]) ?? [];
  if (pmCols.includes('user_id')) db.exec('DROP TABLE project_members');
  db.exec(ESCROW_SCHEMA);
  if (db.exec('SELECT COUNT(*) FROM escrow_projects')[0].values[0][0] > 0) return;

  const day = 864e5;
  const at = (days) => new Date(Date.now() + days * day).toISOString();
  const ymd = (days) => at(days).slice(0, 10);
  const one = (sql, params = []) => {
    const stmt = db.prepare(sql);
    stmt.bind(params);
    const row = stmt.step() ? stmt.getAsObject() : null;
    stmt.free();
    return row;
  };
  const insert = (sql, params) => {
    db.run(sql, params);
    return db.exec('SELECT last_insert_rowid()')[0].values[0][0];
  };
  const hostId = 'seed-host-1';
  const site = one(
    `SELECT p.id AS property_id, MIN(u.id) AS unit_id FROM properties p JOIN units u ON u.property_id = p.id
     WHERE p.id LIKE 'seed-%' GROUP BY p.id ORDER BY p.created_at LIMIT 1`
  );
  const roofSite = one(
    `SELECT p.id AS property_id FROM properties p WHERE p.id LIKE 'seed-%' AND p.id <> ? ORDER BY p.created_at LIMIT 1`,
    [site?.property_id ?? '']
  ) ?? site;
  if (!site) return;

  // Contractor logins: Alex (GC, created by the documents step), a sub and an inspector.
  const profile = (id, email, name, role) => {
    db.run(
      `INSERT OR IGNORE INTO profiles (id, email, username, image, created_at, updated_at, role) VALUES (?, ?, ?, NULL, ?, ?, ?)`,
      [id, email, name, at(-60), at(-60), role]
    );
    db.run('UPDATE profiles SET role = ? WHERE id = ?', [role, id]);
  };
  profile('seed-contractor', 'alex@propertyrental.example', 'Alex Contractor', 'contractor');
  profile('sample-sub-1', 'sample.sub@example.com', 'Sample Sub (Arch Electric)', 'subcontractor');
  profile('sample-inspector-1', 'sample.inspector@example.com', 'Sample Inspector', 'inspector');

  const contractor = (row) =>
    insert(
      `INSERT INTO contractors (user_id, parent_id, kind, company_name, contact_name, email, phone, trade, license_number,
         license_state, coi_expires_on, w9_status, payouts_enabled, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      [row.user ?? null, row.parent ?? null, row.parent ? 'sub' : 'general', row.name, row.contact, row.email, row.phone ?? null,
        row.trade, row.license ?? null, row.license ? 'MO' : null, row.coi, row.w9, row.status ?? 'active', at(-60), at(-60)]
    );
  const gc = contractor({ user: 'seed-contractor', name: 'Sample Gateway Builders', contact: 'Alex Contractor', email: 'alex@propertyrental.example', phone: '314-555-0100', trade: 'general', license: 'MO-GC-000123', coi: ymd(220), w9: 'received' });
  const electric = contractor({ user: 'sample-sub-1', parent: gc, name: 'Sample Arch Electric', contact: 'Sample Sub', email: 'sample.sub@example.com', trade: 'electrical', license: 'MO-EL-000456', coi: ymd(18), w9: 'received' });
  const plumbing = contractor({ parent: gc, name: 'Sample Riverfront Plumbing', contact: 'Sample Plumber', email: 'sample.plumber@example.com', trade: 'plumbing', license: 'MO-PL-000789', coi: ymd(-9), w9: 'received' });
  const roofer = contractor({ name: 'Sample Lafayette Roofing', contact: 'Sample Roofer', email: 'sample.roofer@example.com', phone: '314-555-0140', trade: 'roofing', license: 'MO-RF-000321', coi: ymd(300), w9: 'missing' });
  const inspector = contractor({ user: 'sample-inspector-1', name: 'Sample Show-Me Inspections', contact: 'Sample Inspector', email: 'sample.inspector@example.com', trade: 'inspection', coi: ymd(400), w9: 'received' });

  const project = (row) =>
    insert(
      `INSERT INTO escrow_projects (property_id, unit_id, gc_contractor_id, title, kind, scope, contract_cents, retainage_bps,
         funding_mode, status, starts_on, target_completion_on, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [row.property, row.unit ?? null, row.gc ?? null, row.title, row.kind, row.scope, row.contract, row.retainage, row.funding,
        row.status, row.starts, row.target, hostId, at(-40), at(-40)]
    );
  const member = (projectId, contractorId, role) =>
    db.run('INSERT INTO project_members (project_id, contractor_id, role, created_at) VALUES (?, ?, ?, ?)', [projectId, contractorId, role, at(-40)]);
  const milestone = (projectId, position, row) =>
    insert(
      `INSERT INTO milestones (project_id, position, title, description, amount_cents, due_on, assignee_contractor_id, requires_photos,
         requires_inspection, requires_lien_waiver, requires_inspector_approval, status, approved_at, approved_by, released_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)`,
      [projectId, position, row.title, row.description ?? null, row.amount, row.due ?? null, row.assignee ?? null, row.photos ?? 1,
        row.inspection ?? 0, row.inspector ?? 0, row.status ?? 'pending', row.approvedAt ?? null, row.approvedAt ? hostId : null,
        row.releasedAt ?? null, at(-40), at(-40)]
    );
  const ledger = (row) =>
    db.run(
      `INSERT INTO escrow_ledger (project_id, milestone_id, contractor_id, entry_type, debit_account, credit_account, amount_cents, memo,
         method, idempotency_key, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?, ?, ?)`,
      [row.project, row.milestone ?? null, row.contractor ?? null, row.type, row.debit, row.credit, row.amount, row.memo, row.key ?? null, hostId, row.at]
    );
  const fund = (projectId, amount, memo, when) => {
    ledger({ project: projectId, type: 'funded', debit: 'escrow_clearing', credit: 'owner_funding', amount, memo, at: when });
    ledger({ project: projectId, type: 'held', debit: 'escrow_held', credit: 'escrow_clearing', amount, memo, at: when });
  };
  const submission = (milestoneId, contractorId, by, notes, status, when, evidence) => {
    const id = insert(
      `INSERT INTO milestone_submissions (milestone_id, contractor_id, submitted_by, notes, status, decided_by, decided_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [milestoneId, contractorId, by, notes, status, status === 'approved' ? hostId : null, status === 'approved' ? when : null, when]
    );
    for (const [kind, label, url, documentId] of evidence) {
      db.run('INSERT INTO milestone_evidence (submission_id, kind, label, url, document_id, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
        id, kind, label, url, documentId ?? null, by, when,
      ]);
    }
    return id;
  };
  const waiver = (projectId, milestoneId, contractorId, kind, amount, signed, documentId = null) =>
    db.run(
      `INSERT INTO lien_waivers (project_id, milestone_id, contractor_id, kind, scope, through_amount_cents, signed_on, document_id, recorded_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [projectId, milestoneId, contractorId, kind, milestoneId ? 'progress' : 'final', amount, signed, documentId, hostId, at(0)]
    );
  const photo = (n) => ['photo', `Sample photo ${n}`, `https://example.com/sample-photos/${n}.jpg`];

  // 1. Kitchen turnover: $48,500, 10% retainage, funded milestone by milestone.
  const kitchen = project({
    property: site.property_id, unit: site.unit_id, gc, title: 'Sample kitchen turnover', kind: 'turnover', contract: 4850000,
    retainage: 1000, funding: 'per_milestone', status: 'active', starts: ymd(-30), target: ymd(45),
    scope: 'Sample scope: replace cabinets and counters, new LVP flooring, add two 20A kitchen circuits, relocate the sink, paint.',
  });
  member(kitchen, gc, 'gc');
  member(kitchen, electric, 'sub');
  member(kitchen, plumbing, 'sub');
  member(kitchen, inspector, 'inspector');
  const k = [
    milestone(kitchen, 1, { title: 'Mobilization / deposit', description: 'Permits pulled, cabinets ordered.', amount: 485000, due: ymd(-25), photos: 0, status: 'released', approvedAt: at(-24), releasedAt: at(-23) }),
    milestone(kitchen, 2, { title: 'Rough-in complete', description: 'Rough plumbing and the two new circuits in place.', amount: 1455000, due: ymd(-2), status: 'submitted' }),
    milestone(kitchen, 3, { title: 'Inspection passed', description: 'City rough-in inspection passed; report attached.', amount: 970000, due: ymd(12), inspection: 1, inspector: 1 }),
    milestone(kitchen, 4, { title: 'Substantial completion', description: 'Cabinets, counters, flooring and fixtures installed.', amount: 1455000, due: ymd(32) }),
    milestone(kitchen, 5, { title: 'Punch list / final', description: 'Punch list closed, final inspection, warranties handed over.', amount: 485000, due: ymd(45), inspection: 1 }),
  ];
  fund(kitchen, 485000, 'Sample wire #1001 (deposit)', at(-28));
  submission(k[0], gc, 'seed-contractor', 'Permits issued; cabinet order confirmation attached.', 'approved', at(-24), [['invoice', 'Sample invoice #1', 'https://example.com/sample-invoices/1.pdf']]);
  waiver(kitchen, k[0], gc, 'conditional', 436500, ymd(-24));
  ledger({ project: kitchen, milestone: k[0], contractor: gc, type: 'retained', debit: 'retainage_held', credit: 'escrow_held', amount: 48500, memo: 'Retainage on Mobilization / deposit', key: `retain-${k[0]}`, at: at(-23) });
  ledger({ project: kitchen, milestone: k[0], contractor: gc, type: 'released', debit: 'contractor_payout', credit: 'escrow_held', amount: 436500, memo: 'Mobilization / deposit', key: `release-${k[0]}-${gc}`, at: at(-23) });
  waiver(kitchen, k[0], gc, 'unconditional', 436500, ymd(-20));
  fund(kitchen, 1455000, 'Sample wire #1002 (rough-in)', at(-6));
  db.run('INSERT INTO milestone_splits (milestone_id, contractor_id, amount_cents, created_at) VALUES (?, ?, ?, ?)', [k[1], electric, 400000, at(-5)]);
  const waiverDoc = one("SELECT id FROM documents WHERE id = 'seed-doc-waiver'")?.id ?? null;
  submission(k[1], gc, 'seed-contractor', 'Rough plumbing and electrical complete; ready for review.', 'pending', at(-1), [
    photo(1), photo(2), photo(3), ['invoice', 'Sample invoice #2', 'https://example.com/sample-invoices/2.pdf'],
    ...(waiverDoc ? [['lien_waiver', 'Sample conditional lien waiver (rough-in)', null, waiverDoc]] : []),
  ]);

  // 2. Roof replacement: $22,000, 5% retainage, fully funded, one milestone in dispute.
  const roof = project({
    property: roofSite.property_id, gc: roofer, title: 'Sample roof replacement', kind: 'capex', contract: 2200000, retainage: 500,
    funding: 'full', status: 'active', starts: ymd(-20), target: ymd(10),
    scope: 'Sample scope: tear off two layers, replace damaged decking as found, ice and water shield, architectural shingles.',
  });
  member(roof, roofer, 'gc');
  const r = [
    milestone(roof, 1, { title: 'Tear-off and dry-in', amount: 880000, due: ymd(-12), status: 'released', approvedAt: at(-11), releasedAt: at(-10) }),
    milestone(roof, 2, { title: 'Shingles and flashing', amount: 1100000, due: ymd(-1), status: 'disputed' }),
    milestone(roof, 3, { title: 'Final clean-up and warranty', amount: 220000, due: ymd(10) }),
  ];
  fund(roof, 2200000, 'Sample wire #2001 (full contract)', at(-19));
  submission(r[0], roofer, null, 'Tear-off done, dried in before the rain.', 'approved', at(-11), [photo(4), photo(5)]);
  waiver(roof, r[0], roofer, 'conditional', 836000, ymd(-11));
  ledger({ project: roof, milestone: r[0], contractor: roofer, type: 'retained', debit: 'retainage_held', credit: 'escrow_held', amount: 44000, memo: 'Retainage on Tear-off and dry-in', key: `retain-${r[0]}`, at: at(-10) });
  ledger({ project: roof, milestone: r[0], contractor: roofer, type: 'released', debit: 'contractor_payout', credit: 'escrow_held', amount: 836000, memo: 'Tear-off and dry-in', key: `release-${r[0]}-${roofer}`, at: at(-10) });
  submission(r[1], roofer, null, 'Shingles installed.', 'pending', at(-3), [photo(6)]);
  const dispute = insert(
    `INSERT INTO disputes (project_id, milestone_id, opened_by, opened_by_role, reason, status, created_at) VALUES (?, ?, ?, 'landlord', ?, 'open', ?)`,
    [roof, r[1], hostId, 'Sample dispute: step flashing at the chimney is missing and there is a leak stain in the attic.', at(-2)]
  );
  for (const [role, author, body, when] of [
    ['landlord', hostId, 'Sample dispute: step flashing at the chimney is missing and there is a leak stain in the attic.', at(-2)],
    ['contractor', null, 'We will reflash the chimney Thursday and send photos.', at(-1)],
  ]) {
    db.run('INSERT INTO dispute_messages (dispute_id, author, author_role, body, created_at) VALUES (?, ?, ?, ?, ?)', [dispute, author, role, body, when]);
  }
  db.run(
    `INSERT INTO change_orders (project_id, milestone_id, title, reason, amount_delta_cents, days_delta, status, requested_by_contractor_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'proposed', ?, ?)`,
    [roof, r[1], 'Replace 6 sheets of rotted decking', 'Sample change order: found during tear-off; $190 per sheet installed.', 114000, 1, roofer, at(-9)]
  );

  // 3. Draft: common-area repaint, milestones set, no GC chosen yet.
  const paint = project({
    property: site.property_id, title: 'Sample hallway repaint', kind: 'repair', contract: 680000, retainage: 1000,
    funding: 'per_milestone', status: 'draft', starts: ymd(20), target: ymd(35), scope: 'Sample scope: patch and repaint common hallways and stairwell.',
  });
  milestone(paint, 1, { title: 'Prep and prime', amount: 340000, due: ymd(25) });
  milestone(paint, 2, { title: 'Finish coats and touch-up', amount: 340000, due: ymd(35) });

  // Documents seeded by v12 pointed at a placeholder project id; link them to the kitchen project.
  db.run("UPDATE documents SET project_id = ? WHERE project_id = '11111111-1111-4111-8111-111111111111'", [String(kitchen)]);
  db.run("UPDATE documents SET milestone_id = ? WHERE id = 'seed-doc-waiver'", [String(k[1])]);
}

const PROPERTY_DATA_SCHEMA = `
CREATE TABLE IF NOT EXISTS property_data_cache (
  id TEXT PRIMARY KEY,
  org_id TEXT,
  property_id TEXT,
  unit_id INTEGER,
  provider TEXT NOT NULL,
  cache_key TEXT NOT NULL,
  payload TEXT NOT NULL,
  is_sample INTEGER NOT NULL DEFAULT 1,
  fetched_at TEXT,
  expires_at TEXT,
  created_at TEXT,
  updated_at TEXT,
  UNIQUE (provider, cache_key)
);
CREATE INDEX IF NOT EXISTS property_data_cache_property_idx ON property_data_cache (property_id, provider);
CREATE TABLE IF NOT EXISTS property_data_shared_cache (
  provider TEXT NOT NULL,
  cache_key TEXT NOT NULL,
  payload TEXT NOT NULL,
  fetched_at TEXT,
  expires_at TEXT,
  PRIMARY KEY (provider, cache_key)
);
CREATE TABLE IF NOT EXISTS property_data_usage (
  provider TEXT NOT NULL,
  period TEXT NOT NULL,
  call_count INTEGER NOT NULL DEFAULT 0,
  call_limit INTEGER NOT NULL,
  updated_at TEXT,
  PRIMARY KEY (provider, period)
);
CREATE TABLE IF NOT EXISTS lease_renewal_alerts (
  id TEXT PRIMARY KEY,
  org_id TEXT,
  lease_id INTEGER NOT NULL,
  unit_id INTEGER NOT NULL,
  property_id TEXT NOT NULL,
  window_end TEXT NOT NULL,
  current_rent_cents INTEGER NOT NULL,
  suggested_rent_cents INTEGER,
  rentcast_rent_cents INTEGER,
  rentcast_low_cents INTEGER,
  rentcast_high_cents INTEGER,
  hud_fmr_cents INTEGER,
  hud_year TEXT,
  suggestion_note TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  landlord_note TEXT,
  approved_by TEXT,
  approved_at TEXT,
  created_at TEXT,
  updated_at TEXT,
  UNIQUE (lease_id, window_end)
);
`;

function seedPropertyData(db) {
  const now = new Date().toISOString();
  try {
    db.run("UPDATE profiles SET username = 'Demo Landlord' WHERE id = 'seed-host-1'");
    db.run("UPDATE profiles SET username = 'Demo Tenant' WHERE id = 'seed-renter'");
  } catch {}

  const listings = db.exec("SELECT id, street, city, state, zipcode FROM properties WHERE id LIKE 'seed-%'")[0];
  if (listings) {
    for (const [propertyId, street, city, state, zipcode] of listings.values) {
      const lookup = sampleLookup({ street, city, state, zipcode });
      const rows = [
        ['usps', lookup.address],
        ['rentcast_property', lookup.facts],
        ['rentcast_rent', lookup.rentEstimate],
        ['hud_fmr', lookup.hud.fmr],
        ['hud_il', lookup.hud.incomeLimits],
        ['walkscore', lookup.walkscore],
      ];
      for (const [provider, payload] of rows) {
        db.run(
          `INSERT OR REPLACE INTO property_data_cache
             (id, property_id, provider, cache_key, payload, is_sample, fetched_at, created_at)
           VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
          [`sample-${propertyId}-${provider}`, propertyId, provider, `${propertyId}:${provider}`, JSON.stringify(payload), now, now]
        );
      }
    }
  }

  // The second seeded lease already ends next month (within the 90-day window).
  const soon = db.exec(
    `SELECT l.id, l.unit_id, u.property_id, l.end_date, l.rent_cents
     FROM leases l JOIN units u ON u.id = l.unit_id
     WHERE l.status = 'active' AND l.end_date >= date('now') AND l.end_date <= date('now', '+90 days')
     ORDER BY l.end_date LIMIT 1`
  )[0]?.values[0];
  if (soon) {
    const [leaseId, unitId, propertyId, endDate, rentCents] = soon;
    const suggested = 3200 * 100;
    const fmr = 2600 * 100;
    db.run(
      `INSERT OR IGNORE INTO lease_renewal_alerts (
         id, lease_id, unit_id, property_id, window_end, current_rent_cents, suggested_rent_cents,
         rentcast_rent_cents, rentcast_low_cents, rentcast_high_cents, hud_fmr_cents, hud_year,
         suggestion_note, status, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'sample', ?, 'pending', ?, ?)`,
      [
        'sample-renewal-1',
        leaseId,
        unitId,
        propertyId,
        endDate,
        rentCents,
        suggested,
        suggested,
        2900 * 100,
        3500 * 100,
        fmr,
        'Sample data for the Timeless Carat demo. Suggested asking rent is the sample RentCast estimate; HUD FMR is a labeled sample figure, not a live API response.',
        now,
        now,
      ]
    );
  }
}

const OFFMARKET_SCHEMA = `
CREATE TABLE IF NOT EXISTS offmarket_listings (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL DEFAULT 'seed-org',
  owner_user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  intent TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  title TEXT NOT NULL,
  description TEXT,
  property_type TEXT NOT NULL DEFAULT 'House',
  beds INTEGER NOT NULL DEFAULT 0,
  baths REAL NOT NULL DEFAULT 0,
  square_feet INTEGER,
  year_built INTEGER,
  city TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'MO',
  zipcode TEXT,
  county TEXT,
  neighborhood TEXT,
  street TEXT,
  list_price_cents INTEGER,
  rent_cents INTEGER,
  available_on TEXT,
  images TEXT NOT NULL DEFAULT '[]',
  ownership_status TEXT NOT NULL DEFAULT 'unverified',
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS offmarket_listing_terms (
  listing_id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL DEFAULT 'seed-org',
  move_price_cents INTEGER,
  street TEXT,
  contact_email TEXT,
  contact_phone TEXT,
  notes TEXT,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS offmarket_seeker_criteria (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL DEFAULT 'seed-org',
  user_id TEXT NOT NULL,
  intent TEXT NOT NULL,
  label TEXT,
  state TEXT NOT NULL DEFAULT 'MO',
  cities TEXT NOT NULL DEFAULT '[]',
  zipcodes TEXT NOT NULL DEFAULT '[]',
  counties TEXT NOT NULL DEFAULT '[]',
  min_price_cents INTEGER,
  max_price_cents INTEGER,
  min_beds INTEGER,
  min_baths REAL,
  min_square_feet INTEGER,
  property_types TEXT NOT NULL DEFAULT '[]',
  is_active INTEGER NOT NULL DEFAULT 1,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS offmarket_matches (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL DEFAULT 'seed-org',
  listing_id TEXT NOT NULL,
  criteria_id TEXT NOT NULL,
  owner_user_id TEXT NOT NULL,
  seeker_user_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'proposed',
  owner_consented_at TEXT,
  seeker_consented_at TEXT,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (listing_id, criteria_id)
);
CREATE TABLE IF NOT EXISTS offmarket_messages (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL DEFAULT 'seed-org',
  match_id TEXT NOT NULL,
  sender TEXT NOT NULL,
  body TEXT NOT NULL,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS offmarket_blocks (
  org_id TEXT NOT NULL DEFAULT 'seed-org',
  blocker_user_id TEXT NOT NULL,
  blocked_user_id TEXT NOT NULL,
  reason TEXT,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (blocker_user_id, blocked_user_id)
);
CREATE TABLE IF NOT EXISTS offmarket_reports (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL DEFAULT 'seed-org',
  reporter_user_id TEXT NOT NULL,
  subject_user_id TEXT,
  listing_id TEXT,
  match_id TEXT,
  message_id TEXT,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  reviewed_by TEXT,
  reviewed_at TEXT,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS ownership_verifications (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL DEFAULT 'seed-org',
  listing_id TEXT NOT NULL,
  owner_user_id TEXT NOT NULL,
  document_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  notes TEXT,
  reviewed_by TEXT,
  reviewed_at TEXT,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS net_sheet_scenarios (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL DEFAULT 'seed-org',
  user_id TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT 'Untitled estimate',
  inputs TEXT NOT NULL DEFAULT '{}',
  rent_inputs TEXT,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS fair_housing_flags (
  id TEXT PRIMARY KEY,
  org_id TEXT,
  user_id TEXT,
  listing_id TEXT,
  match_id TEXT,
  source TEXT NOT NULL,
  hits TEXT NOT NULL DEFAULT '[]',
  excerpt TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`;

function seedOffmarket(db) {
  if (db.exec('SELECT COUNT(*) FROM offmarket_listings')[0].values[0][0] > 0) return;
  const now = new Date().toISOString();
  const hostId = 'seed-host-1';
  const renterId = 'seed-renter';
  const fsbo = 'seed-offmarket-fsbo';
  const mmm = 'seed-offmarket-mmm';
  const criteria = 'seed-offmarket-criteria';
  const match = 'seed-offmarket-match';
  db.run(
    `INSERT INTO offmarket_listings (
       id, org_id, owner_user_id, kind, intent, status, title, description, property_type, beds, baths, square_feet,
       city, state, zipcode, county, neighborhood, street, list_price_cents, ownership_status, is_sample, created_at, updated_at
     ) VALUES (?, 'seed-org', ?, 'fsbo', 'sale', 'active', ?, ?, 'House', 3, 2, 1600, 'St. Charles', 'MO', '63301',
       'St. Charles County', 'Historic Main Street', '100 Sample Ave', 32500000, 'verified', 1, ?, ?)`,
    [fsbo, hostId, 'Sample brick two-story in St. Charles', 'Sample owner-listed home near the riverfront. Clearly labeled sample data.', now, now]
  );
  db.run(
    `INSERT INTO offmarket_listing_terms (listing_id, org_id, contact_email, is_sample, created_at, updated_at)
     VALUES (?, 'seed-org', 'host@propertyrental.example', 1, ?, ?)`,
    [fsbo, now, now]
  );
  db.run(
    `INSERT INTO offmarket_listings (
       id, org_id, owner_user_id, kind, intent, status, title, description, property_type, beds, baths, square_feet,
       city, state, zipcode, county, neighborhood, street, ownership_status, is_sample, created_at, updated_at
     ) VALUES (?, 'seed-org', ?, 'make_me_move', 'sale', 'active', ?, ?, 'House', 2, 1, 1100, 'St. Louis', 'MO', '63108',
       'St. Louis City', 'Central West End', NULL, 'pending', 1, ?, ?)`,
    [mmm, hostId, 'Sample bungalow near Forest Park', 'Sample private Make Me Move post. The asking price stays hidden until both sides opt in.', now, now]
  );
  db.run(
    `INSERT INTO offmarket_listing_terms (listing_id, org_id, move_price_cents, street, contact_email, is_sample, created_at, updated_at)
     VALUES (?, 'seed-org', 28000000, '200 Private Ln', 'host@propertyrental.example', 1, ?, ?)`,
    [mmm, now, now]
  );
  db.run(
    `INSERT INTO offmarket_seeker_criteria (
       id, org_id, user_id, intent, label, state, cities, counties, min_price_cents, max_price_cents, min_beds, is_active, is_sample, created_at, updated_at
     ) VALUES (?, 'seed-org', ?, 'buy', 'Sample St. Louis search', 'MO', ?, ?, 20000000, 30000000, 2, 1, 1, ?, ?)`,
    [criteria, renterId, JSON.stringify(['St. Louis']), JSON.stringify(['St. Louis City']), now, now]
  );
  db.run(
    `INSERT INTO offmarket_matches (
       id, org_id, listing_id, criteria_id, owner_user_id, seeker_user_id, status, is_sample, created_at, updated_at
     ) VALUES (?, 'seed-org', ?, ?, ?, ?, 'proposed', 1, ?, ?)`,
    [match, mmm, criteria, hostId, renterId, now, now]
  );
  db.run(
    `INSERT INTO net_sheet_scenarios (id, org_id, user_id, label, inputs, is_sample, created_at, updated_at)
     VALUES ('seed-offmarket-sheet', 'seed-org', ?, 'Sample sale estimate', ?, 1, ?, ?)`,
    [hostId, JSON.stringify({ salePriceCents: 32500000, mortgagePayoffCents: 10000000, commissionMode: 'none', stateCode: 'MO', titleFeesCents: 0, escrowFeesCents: 0 }), now, now]
  );
}

function migrate(db) {
  const version = db.exec('PRAGMA user_version')[0].values[0][0];
  if (version >= SCHEMA_VERSION) return false;
  // The demo database's history: each step adds schema and sample data. Steps before 11 still say `users`.
  db.exec('BEGIN');
  if (version < 11) db.exec(SCHEMA);
  if (version === 0) seed(db);
  if (version < 2) seedDemo(db);
  if (version < 3) {
    db.exec(MANAGEMENT_SCHEMA);
    db.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user'");
    db.run("UPDATE users SET role = 'admin' WHERE id = 'seed-host-1'");
    seedManagement(db);
  }
  if (version < 4) {
    // Repairs snapshots persisted at v3 by an intermediate build that lacked parts of the v3 step.
    const userColumns = db.exec('PRAGMA table_info(users)')[0]?.values.map((col) => col[1]) ?? [];
    if (!userColumns.includes('role')) {
      db.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user'");
    }
    db.exec(MANAGEMENT_SCHEMA);
    if (db.exec('SELECT COUNT(*) FROM units')[0].values[0][0] === 0) seedManagement(db);
    db.run("UPDATE users SET role = 'admin' WHERE id = 'seed-host-1'");
  }
  if (version < 5) seedRenterDemo(db);
  if (version < 6) seedRenterWorkOrders(db);
  if (version < 7) migrateTickets(db);
  if (version < 8) migrateListings(db);
  if (version < 9) migrateCrm(db);
  if (version < 10) migrateApplications(db);
  if (version < 11) migrateProfiles(db);
  if (version < 12) {
    db.exec(DOCUMENT_SCHEMA);
    seedDocuments(db);
  }
  if (version < 13) seedEscrow(db);
  if (version < 14) {
    // property-data branch (it numbered this step 12 too; renumbered when merged after documents/escrow).
    db.exec(PROPERTY_DATA_SCHEMA);
    seedPropertyData(db);
  }
  // applications-reviews branch (numbered 12 there; renumbered when merged).
  if (version < 15) migrateApplicationsReviews(db);
  // renter-buyer-seller-tools: renter transparency, off-market/DIY seller tools, all-in cost & neighborhood layers.
  if (version < 16) {
    db.exec(TRANSPARENCY_SCHEMA);
    seedTransparency(db);
    db.exec(OFFMARKET_SCHEMA);
    seedOffmarket(db);
  }
  db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  db.exec('COMMIT');
  return true;
}

let dbPromise = null;
let persistQueue = Promise.resolve();

async function openDatabase() {
  // The browser build requests sql-wasm-browser.wasm; it is byte-identical to the copy in public/.
  const SQL = await initSqlJs({ locateFile: () => '/sql-wasm.wasm' });
  const snapshot = await readSnapshot();
  const db = snapshot ? new SQL.Database(snapshot) : new SQL.Database();
  db.exec('PRAGMA foreign_keys = ON');
  if (migrate(db)) await persist(db);
  return db;
}

function getDb() {
  if (!DEMO_DATA) throw new Error('The browser database is only used in demo mode.');
  if (typeof window === 'undefined') {
    throw new Error('The browser SQL database is only available in the browser.');
  }
  // Hot reloads re-evaluate this module; caching on window keeps a single WebAssembly
  // instance per tab instead of leaking one per edit until the browser runs out of memory.
  dbPromise ??= window.__propertyRentalDb ?? null;
  if (!dbPromise) {
    dbPromise = openDatabase().catch((error) => {
      dbPromise = null;
      window.__propertyRentalDb = null;
      throw error;
    });
    window.__propertyRentalDb = dbPromise;
  }
  return dbPromise;
}

function persist(db) {
  // export() resets connection pragmas, so foreign keys are re-enabled afterwards.
  const bytes = db.export();
  db.exec('PRAGMA foreign_keys = ON');
  persistQueue = persistQueue.then(() => writeSnapshot(bytes));
  return persistQueue;
}

export async function query(sql, params = []) {
  const db = await getDb();
  const statement = db.prepare(sql);
  try {
    statement.bind(params);
    const rows = [];
    while (statement.step()) rows.push(statement.getAsObject());
    return rows;
  } finally {
    statement.free();
  }
}

export async function queryOne(sql, params = []) {
  const rows = await query(sql, params);
  return rows[0] ?? null;
}

let transactionQueue = Promise.resolve();

/**
 * Runs `work` inside a transaction and saves the database to IndexedDB on success. `work` may be async, so
 * transactions are queued one at a time (SQLite cannot nest BEGIN).
 */
export function transaction(work) {
  const next = transactionQueue.then(() => runTransaction(work));
  transactionQueue = next.catch(() => {});
  return next;
}

async function runTransaction(work) {
  const db = await getDb();
  const run = (sql, params = []) => {
    db.run(sql, params);
    return db.getRowsModified();
  };
  const get = (sql, params = []) => {
    const statement = db.prepare(sql);
    try {
      statement.bind(params);
      return statement.step() ? statement.getAsObject() : null;
    } finally {
      statement.free();
    }
  };

  db.exec('BEGIN');
  let result;
  try {
    result = await work({ run, get });
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  await persist(db);
  return result;
}

/** The signed-in demo account (the browser keeps a single-row `session` table). */
export async function currentUser() {
  return queryOne('SELECT u.* FROM session s JOIN profiles u ON u.id = s.user_id WHERE s.id = 1');
}

/** Demo mode has one local user, so there is nothing to elevate to. */
export const elevated = (work) => work();
