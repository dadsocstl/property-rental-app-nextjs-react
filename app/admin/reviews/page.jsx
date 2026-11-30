import ReviewsView from '@/components/admin/views/ReviewsView';
import { Suspense } from 'react';

export const metadata = { title: 'Reviews' };

export default function AdminReviewsPage() {
  return (
    <Suspense fallback={null}>
      <ReviewsView />
    </Suspense>
  );
}
