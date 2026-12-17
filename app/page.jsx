import FeaturedProperties from '@/components/FeaturedProperties';
import HomeProperties from '@/components/HomeProperties';
import InfoBoxes from '@/components/InfoBoxes';
import LeaseScanShowcase from '@/components/transparency/LeaseScanShowcase';
import DemoTrySection from '@/components/DemoTrySection';
import Hero from '../components/Hero';

const HomePage = () => {
  return (
    <>
      <Hero />
      <DemoTrySection />
      <InfoBoxes />
      <FeaturedProperties />
      <LeaseScanShowcase />
      <HomeProperties />
    </>
  );
};

export default HomePage;
