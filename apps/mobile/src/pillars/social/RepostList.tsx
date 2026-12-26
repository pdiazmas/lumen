import type { Repost } from '@lumen/contracts';
import { EmptyState, Text, space } from '@lumen/ui';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { usePaged } from '@/api/usePaged';
import { LoadError } from '@/shell/LoadError';
import { Loading } from '@/shell/Loading';
import { LoadMore } from '@/shell/LoadMore';
import { discoveryApi } from './api';
import { PostCard } from './PostCard';

/** Pestaña de reposts del perfil (SOC-14): la nota y la publicación con su autor. */
export function RepostList({ accountId }: { accountId: string }) {
  const { t } = useTranslation();
  const fetchPage = useCallback(
    async (cursor: string | null) => {
      const page = await discoveryApi.repostsOf(accountId, cursor);
      return { items: page.reposts, next: page.next };
    },
    [accountId],
  );
  const paged = usePaged<Repost>(fetchPage);
  const { items, loaded, failed, reload } = paged;
  return (
    <>
      {failed ? <LoadError onRetry={reload} /> : null}
      {!loaded && !failed ? <Loading /> : null}
      {loaded && !items.length ? (
        <EmptyState icon="girar" title={t('social.noReposts')} text={t('social.noRepostsText')} />
      ) : null}
      <View style={{ gap: space[8] }}>
        {items.map((repost) => (
          <View key={repost.post.id} style={{ gap: space[2] }}>
            {repost.note ? <Text>{repost.note}</Text> : null}
            <PostCard post={repost.post} />
          </View>
        ))}
      </View>
      <LoadMore {...paged} />
    </>
  );
}
