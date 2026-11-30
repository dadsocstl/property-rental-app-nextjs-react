import PrescreenView from '@/components/prescreen/PrescreenView';
import { Suspense } from 'react';

export const metadata = {
  title: 'Check availability & book a tour',
  description: 'See the published rental criteria, check if a home fits, and book a tour.',
  robots: { index: false },
};

export default function PrescreenPage() {
  return (
    <Suspense fallback={null}>
      <PrescreenView />
    </Suspense>
  );
}
