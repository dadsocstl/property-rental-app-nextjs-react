'use client';

import { FilterTabs, PageHeader } from '@/components/admin/primitives';
import { ModerationQueue, MyWrittenReviews, ReviewsAboutMe, WriteReviews } from '@/components/reviews/ReviewPanels';
import { useSession } from '@/context/SessionContext';
import { useIsModerator } from '@/hooks/use-applications';
import { MIN_LEASE_DAYS } from '@/lib/reviews';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';

export default function ReviewsView() {
  const { userId } = useSession();
  const params = useSearchParams();
  const { data: moderator } = useIsModerator(userId);
  const [tab, setTab] = useState(params.get('tab') ?? 'write');
  const options = [
    { value: 'write', label: 'Review tenants' },
    { value: 'mine', label: 'Reviews I wrote' },
    { value: 'about', label: 'Reviews about me' },
    ...(moderator ? [{ value: 'moderation', label: 'Moderation' }] : []),
  ];
  return (
    <>
      <PageHeader
        title='Reviews'
        description={`Review tenants after a lease ends or has run ${MIN_LEASE_DAYS} days. Tenant reviews are visible only to landlords who manage that renter's application or tenancy, and to the renter.`}
      />
      <FilterTabs label='Review sections' value={tab} onChange={setTab} options={options} />
      {tab === 'write' && <WriteReviews kind='tenant' />}
      {tab === 'mine' && <MyWrittenReviews />}
      {tab === 'about' && <ReviewsAboutMe />}
      {tab === 'moderation' && moderator && <ModerationQueue />}
    </>
  );
}
