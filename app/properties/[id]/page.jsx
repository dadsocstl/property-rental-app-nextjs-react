import PropertyView from '@/components/views/PropertyView';

const PropertyPage = async ({ params }) => {
  const { id } = await params;
  return <PropertyView id={id} />;
};

export default PropertyPage;
