import type { DatingProfile, ReceivedLike } from '@lumen/contracts';
import {
  Avatar,
  Button,
  EmptyState,
  Icon,
  ListItem,
  SecurityAlert,
  Text,
  Toast,
  space,
  useTheme,
  StatusText,
} from '@lumen/ui';
import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useStillHere } from '@/shell/useStillHere';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useNeedsVerification, VerifyScreen } from '@/shell/VerifyFirst';
import { useTimeAgo } from '@/shell/useFormatDate';
import { citasApi } from './api';
import { CitasAvatar } from './CitasMedia';
import { Comment } from './Comment';
import { ImproveProfile } from './ImproveProfile';
import { nameOf } from './ProfileView';
import { sendLike, type LikeOutcome } from './useDiscover';
import { useLikedText } from './useLikedText';
import { hasPlans } from '@/pillars/registry';

/** En vez de una cara: con el plan gratis no se sabe de quién es el like. */
const Unknown = ({ superlike }: { superlike: boolean }) => (
  <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
    <Icon name={superlike ? 'estrella' : 'me-gusta'} tone={superlike ? 'ink' : 'inkMuted'} />
  </View>
);

/** Un like recibido: con Plus, de quién es y su mensaje, y se puede devolver; si no, oculto. */
function LikeRow({
  like,
  last,
  onLiked,
}: {
  like: ReceivedLike;
  last: boolean;
  onLiked: (person: DatingProfile, outcome: LikeOutcome) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const ago = useTimeAgo();
  const { profile } = like;
  const likedText = useLikedText();
  const stillHere = useStillHere();
  const back = useAction(async () => {
    if (!profile) return;
    const { outcome } = await sendLike(profile, { item: null, comment: null, superlike: false });
    onLiked(profile, outcome);
    if (outcome === 'match' && stillHere()) router.push(`/citas/match/${profile.accountId}`);
  });
  const when = ago(like.likedAt);
  const kind = like.superlike ? t('citas.superlikeTag') : undefined;
  if (!profile) {
    return (
      <ListItem
        leading={
          <Avatar name={t('citas.someone')} photo={<Unknown superlike={like.superlike} />} />
        }
        title={t('citas.someoneLikedYou')}
        subtitle={[kind, when].filter(Boolean).join(' · ')}
        last={last}
      />
    );
  }
  const name = nameOf(profile);
  const liked = likedText(name, like.item);
  return (
    <View style={{ borderBottomWidth: last ? 0 : 1, borderBottomColor: colors.border }}>
      <ListItem
        leading={<CitasAvatar profile={profile} name={name} />}
        title={t('citas.nameAge', { name, age: profile.age })}
        subtitle={[kind, when].filter(Boolean).join(' · ')}
        last
        onPress={() =>
          router.push({
            pathname: '/citas/persona/[id]',
            params: { id: profile.accountId, responder: '1' },
          })
        }
        trailingControl
        trailing={
          <Button
            label={t('citas.likeShort')}
            accessibilityLabel={t('citas.likeBack', { name })}
            variant="solid"
            small
            centered
            loading={back.busy}
            onPress={() => void back.run()}
          />
        }
      />
      {liked || like.comment || back.error ? (
        <View style={{ gap: space[1], paddingBottom: space[3] }}>
          {liked ? (
            <Text variant="bodySm" tone="inkMuted">
              {liked}
            </Text>
          ) : null}
          {like.comment ? <Comment text={like.comment} /> : null}
          <StatusText message={back.error} />
        </View>
      ) : null}
    </View>
  );
}

/** Te han dado like (m-cit-likes, CIT-09): quién, solo con Plus o Premium (CIT-30). */
export default function ReceivedLikes() {
  const { t } = useTranslation();
  const { data, failed, missing, reload } = useFocusedResource(citasApi.receivedLikes);
  const [notice, setNotice] = useState<string | null>(null);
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
  // Sin perfil o retirado: la portada dice qué hacer.
  if (missing) return <Redirect href="/citas" />;
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      stale={failed && !!data}
      loading={!data && !failed}
      header={<ScreenHeader title={t('citas.likesTitle')} leading={<BackButton />} />}
      footer={
        data && !data.visible && likes.length ? (
          <View style={{ gap: space[2] }}>
            {hasPlans() ? (
              <Button
                label={t('citas.seeWhoLiked')}
                block
                onPress={() => router.push('/citas/planes')}
              />
            ) : null}
            <Button
              label={t('citas.goDiscover')}
              variant="ghost"
              centered
              onPress={() => router.dismissTo('/citas')}
            />
          </View>
        ) : undefined
      }
    >
      <View style={{ gap: space[4] }}>
        {notice ? <Toast message={notice} /> : null}
        {likes.length ? (
          <View>
            {likes.map((like, i) => (
              <LikeRow
                key={`${like.likedAt}-${i}`}
                like={like}
                last={i === likes.length - 1}
                onLiked={(person, outcome) => {
                  setAnswered((ids) => new Set(ids).add(person.accountId));
                  setNotice(outcome === 'gone' ? t('citas.gone', { name: nameOf(person) }) : null);
                }}
              />
            ))}
          </View>
        ) : null}
        {data && !data.visible && likes.length && hasPlans() ? (
          <SecurityAlert
            tone="info"
            title={t('citas.seeWithPlus')}
            text={t('citas.seeWithPlusText')}
          />
        ) : null}
        {data && !likes.length ? (
          <EmptyState
            icon="estrella"
            title={t('citas.noLikes')}
            text={t('citas.noLikesText')}
            action={<ImproveProfile />}
          />
        ) : null}
      </View>
    </Screen>
  );
}
