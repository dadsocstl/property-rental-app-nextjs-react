import DocumentLibrary from '@/components/documents/DocumentLibrary';

export const metadata = { title: 'Documents' };

export default function ContractorDocumentsPage() {
  return (
    <DocumentLibrary
      title='Project documents'
      description='Contracts, lien waivers, insurance certificates and other files for the projects you work on.'
      variant='contractor'
    />
  );
}
