'use client';

import profileDefault from '@/assets/images/profile.png';
import ChangePassword from '@/components/ChangePassword';
import ProfileDetails from '@/components/ProfileDetails';
import ProfileProperties from '@/components/ProfileProperties';
import EmptyState from '@/components/EmptyState';
import { DatabaseError } from '@/components/RequireSession';
import Spinner from '@/components/Spinner';
import { useSession } from '@/context/SessionContext';
import { useOwnerProperties } from '@/hooks/use-data';
import Image from 'next/image';

const ProfileView = () => {
  const { session, userId, isLiveAuth } = useSession();
  const { data: properties, error, isLoading } = useOwnerProperties(userId);

  return (
    <section className='bg-background'>
      <div className='container m-auto py-24'>
        <div className='bg-card px-6 py-8 mb-4 shadow-md rounded-md border m-4 md:m-0'>
          <h1 className='text-3xl font-bold mb-4'>Your Profile</h1>
          <div className='flex flex-col md:flex-row'>
            <div className='md:w-1/4 mx-20 mt-10'>
              <div className='mb-4'>
                <Image
                  className='h-32 w-32 md:h-48 md:w-48 rounded-full mx-auto md:mx-0'
                  src={session.user.image || profileDefault}
                  width={200}
                  height={200}
                  alt='User'
                />
              </div>
              <ProfileDetails user={session.user} />
              {isLiveAuth && <ChangePassword />}
            </div>

            <div className='md:w-3/4 md:pl-4'>
              <h2 className='text-xl font-semibold mb-4'>Your Listings</h2>
              {error ? (
                <DatabaseError error={error} />
              ) : isLoading ? (
                <Spinner loading />
              ) : properties.length === 0 ? (
                <EmptyState title='You have no listings yet' actionHref='/properties/add' actionLabel='Add a property' />
              ) : (
                <ProfileProperties properties={properties} />
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default ProfileView;
