import EscrowProjectView from '@/components/escrow/EscrowProjectView';

export const metadata = { title: 'Escrow project' };

export default async function AdminEscrowProjectPage({ params }) {
  const { id } = await params;
  return <EscrowProjectView projectId={id} />;
}
