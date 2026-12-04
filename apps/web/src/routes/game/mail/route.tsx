import { SYSTEM_MAIL_CONVERSATION_ID } from '@app/lib/social/mailNavigation';
import { Navigate, useSearchParams } from 'react-router';

/** Preserve old inbox links in the friends workspace. */
export default function MailPage() {
  const [params] = useSearchParams();
  const next = new URLSearchParams();
  if (params.get('tab') === 'friends' || params.has('addFriend')) {
    const target = params.get('addFriend');
    if (target) next.set('addFriend', target);
  } else {
    next.set('chat', SYSTEM_MAIL_CONVERSATION_ID);
  }
  return (
    <Navigate replace to={`/game/friends${next.size ? `?${next}` : ''}`} />
  );
}
