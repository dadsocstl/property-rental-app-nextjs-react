import MyApplicationsView from '@/components/views/MyApplicationsView';

export const metadata = {
  title: 'My applications',
  description: 'Review your rental application drafts, submitted applications, and landlord decisions.',
  robots: { index: false },
};

export default function RenterApplicationsPage() {
  return <MyApplicationsView />;
}
