import MyApplicationsView from '@/components/views/MyApplicationsView';

export const metadata = { title: 'My applications', robots: { index: false } };

export default function MyApplicationsPage() {
  return <MyApplicationsView />;
}
