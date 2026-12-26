import type { SocialPerson } from '@lumen/contracts';
import { Sheet } from '@lumen/ui';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { usePaged } from '@/api/usePaged';
import { LoadError } from '@/shell/LoadError';
import { Loading } from '@/shell/Loading';
import { LoadMore } from '@/shell/LoadMore';
import { useSession } from '@/state/session';
import { postsApi } from './api';
import { FollowButton } from './FollowButton';
import { openProfile } from './navigation';
import { PersonRow } from './PersonRow';
import { nameOf } from './profileName';

/** Quién ha dado me gusta a una publicación (SOC-17). */
export function LikersSheet({ postId, onClose }: { postId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const me = useSession((s) => s.account?.id);
  const fetchPage = useCallback(
    async (cursor: string | null) => {
      const page = await postsApi.likers(postId, cursor);
      return { items: page.people, next: page.next };
    },
    [postId],
  );
  const paged = usePaged<SocialPerson>(fetchPage);
  const { items, loaded, failed, reload } = paged;
  return (
    <Sheet visible title={t('social.likers')} onClose={onClose}>
      {failed ? <LoadError onRetry={reload} /> : null}
      {!loaded && !failed ? <Loading /> : null}
      <View>
        {items.map((p, i) => (
          <PersonRow
            key={p.accountId}
            person={p}
            last={i === items.length - 1}
            onPress={() => {
              onClose();
              openProfile(p.username);
            }}
            trailing={
              p.accountId === me ? undefined : (
                <FollowButton
                  accountId={p.accountId}
                  state={p.following}
                  name={nameOf(p)}
                  isPrivate={p.private}
                />
              )
            }
          />
        ))}
      </View>
      <LoadMore {...paged} />
    </Sheet>
  );
}
