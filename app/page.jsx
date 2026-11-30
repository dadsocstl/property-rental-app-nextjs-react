import FeaturedProperties from '@/components/FeaturedProperties';
import HomeProperties from '@/components/HomeProperties';
import InfoBoxes from '@/components/InfoBoxes';
import DemoTrySection from '@/components/DemoTrySection';
import Hero from '../components/Hero';

const HomePage = () => {
  return (
    <>
      <Hero />
      <DemoTrySection />
      <InfoBoxes />
      <FeaturedProperties />
      <HomeProperties />
    </>
  );
};

export default HomePage;
