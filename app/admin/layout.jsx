import AdminShell from '@/components/admin/AdminShell';

export const metadata = {
  title: { default: 'Management', template: '%s · Management | Timeless Carat Properties' },
  description: 'Manage units, tenants, leases, rent collection, maintenance, and landlords.',
  robots: { index: false },
};

export default function AdminLayout({ children }) {
  return <AdminShell>{children}</AdminShell>;
}
