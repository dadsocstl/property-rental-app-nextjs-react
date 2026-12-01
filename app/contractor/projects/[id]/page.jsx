import EscrowProjectView from '@/components/escrow/EscrowProjectView';

export const metadata = { title: 'Project' };

export default async function ContractorProjectPage({ params }) {
  const { id } = await params;
  return <EscrowProjectView projectId={id} backHref='/contractor' backLabel='Projects' documentsHref='/contractor/documents' />;
}
