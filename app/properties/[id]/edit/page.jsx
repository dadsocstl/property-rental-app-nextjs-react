import PropertyEditView from '@/components/views/PropertyEditView';

export const metadata = { title: 'Edit property', robots: { index: false } };

const PropertyEditPage = async ({ params }) => {
  const { id } = await params;
  return <PropertyEditView id={id} />;
};

export default PropertyEditPage;
