// Client-safe demo persona list. Emails are not secrets (the shared password never ships to the browser).
// One-click sign-in posts only `{ persona }` to /api/demo/login.

// Official flag is NEXT_PUBLIC_DEMO_LOGIN_ENABLED. NEXT_PUBLIC_DEMO_MODE is accepted as an alias.
export const DEMO_LOGIN_ENABLED =
  process.env.NEXT_PUBLIC_DEMO_LOGIN_ENABLED === 'true' || process.env.NEXT_PUBLIC_DEMO_MODE === 'true';
export const DEMO_MODE = DEMO_LOGIN_ENABLED;

export const DEMO_PERSONAS = [
  {
    id: 'landlord',
    loginLabel: 'Log in as Landlord (demo)',
    name: 'Demo Landlord',
    username: 'Morgan Hale',
    email: 'landlord@demo.timelesscarat.example',
    role: 'Manages the sample portfolio, rent, applications, documents and escrow',
    home: '/admin',
  },
  {
    id: 'tenant',
    loginLabel: 'Log in as Tenant (demo)',
    name: 'Demo Tenant',
    username: 'Jordan Reyes',
    email: 'tenant@demo.timelesscarat.example',
    role: 'Pays rent, files tickets, reads the lease and talks to the assistant',
    home: '/renter',
  },
  {
    id: 'contractor',
    loginLabel: 'Log in as Contractor (demo)',
    name: 'Demo Contractor',
    username: 'Casey Nguyen',
    email: 'contractor@demo.timelesscarat.example',
    role: 'Milestone escrow, project documents and receipts',
    home: '/contractor',
  },
];

export function demoPersona(id) {
  return DEMO_PERSONAS.find((p) => p.id === id) ?? null;
}

export function isDemoEmail(email) {
  const address = String(email ?? '').trim().toLowerCase();
  return DEMO_PERSONAS.some((p) => p.email === address);
}

/** True when the signed-in profile is a live demo persona (or the in-browser sample data set is on). */
export function isDemoAccount(user) {
  if (!user) return false;
  if (user.isDemo) return true;
  return isDemoEmail(user.email);
}
