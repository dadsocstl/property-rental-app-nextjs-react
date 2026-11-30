'use client';

import MessageCard from '@/components/MessageCard';
import EmptyState from '@/components/EmptyState';
import { DatabaseError } from '@/components/RequireSession';
import Spinner from '@/components/Spinner';
import { useSession } from '@/context/SessionContext';
import { useMessages } from '@/hooks/use-data';

const MessagesView = () => {
  const { userId } = useSession();
  const { data: messages, error, isLoading } = useMessages(userId);

  if (error) return <DatabaseError error={error} />;
  if (isLoading) return <Spinner loading />;

  return messages.length === 0 ? (
    <EmptyState title='No messages yet'>
      When someone contacts you about one of your listings, their message will show up here.
    </EmptyState>
  ) : (
    messages.map((message) => <MessageCard key={message._id} message={message} />)
  );
};

export default MessagesView;
