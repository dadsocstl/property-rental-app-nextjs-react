import AdminShell from '@/components/admin/AdminShell';
import OffMarketAdminView from '@/components/admin/views/OffMarketAdminView';

export const metadata = { title: 'Off-market review', robots: { index: false } };

export default function AdminOffMarketPage() {
  return (
    <AdminShell>
      <OffMarketAdminView />
    </AdminShell>
  );
}
