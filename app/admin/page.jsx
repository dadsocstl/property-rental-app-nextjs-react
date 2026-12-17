import OverviewView from '@/components/admin/views/OverviewView';
import IntegrationsStatusPanel from '@/components/integrations/IntegrationsStatusPanel';

export const metadata = { title: 'Overview' };

export default function AdminOverviewPage() {
  return (
    <div className='flex min-w-0 flex-col gap-10'>
      <OverviewView />
      <IntegrationsStatusPanel compact />
    </div>
  );
}
