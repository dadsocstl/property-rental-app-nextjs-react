import ApplicationView from '@/components/views/ApplicationView';

export const metadata = { title: 'Application', robots: { index: false } };

export default async function ApplicationPage({ params }) {
  const { id } = await params;
  return <ApplicationView id={id} />;
}
