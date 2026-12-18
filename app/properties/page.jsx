import PropertySearchForm from '@/components/PropertySearchForm';
import PropertiesView from '@/components/views/PropertiesView';

export const metadata = { title: 'Browse properties' };

const PropertiesPage = async ({ searchParams }) => {
  const { pageSize = 9, page = 1 } = await searchParams;
  return (
    <>
      <section className='min-w-0 overflow-x-clip bg-primary py-4'>
        <div className='container mx-auto flex min-w-0 max-w-7xl flex-col items-start px-4 sm:px-6 lg:px-8'>
          <PropertySearchForm />
        </div>
      </section>
      <section className='min-w-0 overflow-x-clip px-4 py-6'>
        <div className='container mx-auto min-w-0 px-0 py-4 sm:px-4 sm:py-6'>
          <h1 className='mb-4 font-display text-2xl font-bold sm:text-3xl'>Browse Properties</h1>
          <PropertiesView page={parseInt(page) || 1} pageSize={parseInt(pageSize) || 9} />
        </div>
      </section>
    </>
  );
};

export default PropertiesPage;
