import RequireSession from '@/components/RequireSession';
import ProfileView from '@/components/views/ProfileView';

export const metadata = { title: 'Your profile', robots: { index: false } };

const ProfilePage = () => {
  return (
    <RequireSession message='Sign in to see your profile'>
      <ProfileView />
    </RequireSession>
  );
};

export default ProfilePage;
