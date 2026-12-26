import type { ReceivedLike } from '@lumen/contracts';
import { Avatar, Button, EmptyState, ListItem, SecurityAlert, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useNeedsVerification, VerifyScreen } from '@/shell/VerifyFirst';
import { useTimeAgo } from '@/shell/useFormatDate';
import { citasApi } from './api';
import { CitasAvatar } from './CitasMedia';
import { nameOf } from './ProfileView';

/** Un like recibido: con Plus, de quién es y su mensaje, y se puede devolver; si no, oculto. */
function LikeRow({
  like,
  last,
  onLiked,
}: {
  like: ReceivedLike;
  last: boolean;
  onLiked: (id: string) => void;
}) {
  const { t } = useTranslation();
  const ago = useTimeAgo();
  const { profile } = like;
  const back = useAction(async () => {
    if (!profile) return;
    const { match } = await citasApi.like({
      targetId: profile.accountId,
      item: null,
      comment: null,
      superlike: false,
    });
    onLiked(profile.accountId);
    if (match) router.push(`/citas/match/${profile.accountId}`);
  });
  const when = ago(like.likedAt);
  const kind = like.superlike ? t('citas.superlikeTag') : undefined;
  if (!profile) {
    return (
      <ListItem
        leading={<Avatar name="?" />}
        title={t('citas.someoneLikedYou')}
        subtitle={[kind, when].filter(Boolean).join(' · ')}
        last={last}
      />
    );
  }
  const name = nameOf(profile);
  return (
    <ListItem
      leading={<CitasAvatar profile={profile} name={name} />}
      title={t('citas.nameAge', { name, age: profile.age })}
      subtitle={[kind, like.comment ? `«${like.comment}»` : null, when].filter(Boolean).join(' · ')}
      last={last}
      trailing={
        <Button
          label={t('citas.likeBack', { name })}
          variant="solid"
          small
          loading={back.busy}
          onPress={() => void back.run()}
        />
      }
    />
  );
}

/** Te han dado like (m-cit-likes, CIT-09): quién, solo con Plus o Premium (CIT-30). */
export default function ReceivedLikes() {
  const { t } = useTranslation();
  const { data, failed, missing, reload } = useFocusedResource(citasApi.receivedLikes);
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  const likes = (data?.likes ?? []).filter((l) => !l.profile || !answered.has(l.profile.accountId));
  const unverified = useNeedsVerification(missing);
  if (unverified) {
    return (
      <VerifyScreen
        title={t('citas.likesTitle')}
        leading={<BackButton />}
        text={t('citas.welcomeText')}
        back="/citas/likes"
      />
    );
  }
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
      header={<ScreenHeader title={t('citas.likesTitle')} leading={<BackButton />} />}
      footer={
        data && !data.visible && likes.length ? (
          <Button
            label={t('citas.seeWhoLiked')}
            block
            onPress={() => router.push('/citas/planes')}
          />
        ) : undefined
      }
    >
      <View style={{ gap: space[4] }}>
        {likes.length ? (
          <View>
            {likes.map((like, i) => (
              <LikeRow
                key={`${like.likedAt}-${i}`}
                like={like}
                last={i === likes.length - 1}
                onLiked={(id) => setAnswered((ids) => new Set(ids).add(id))}
              />
            ))}
          </View>
        ) : null}
        {data && !data.visible && likes.length ? (
          <SecurityAlert
            tone="info"
            title={t('citas.seeWithPlus')}
            text={t('citas.seeWithPlusText')}
          />
        ) : null}
        {data && !likes.length ? (
          <EmptyState icon="estrella" title={t('citas.noLikes')} text={t('citas.noLikesText')} />
        ) : null}
      </View>
    </Screen>
  );
}
