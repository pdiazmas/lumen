import type { SocialProfile } from '@lumen/contracts';
import { Avatar, EmptyState, ModeSwitcher, Text, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { postsApi, type PeopleList } from './api';
import { MediaImage } from './MediaImage';
import { PostList } from './PostList';

export const nameOf = (p: { displayName: string | null; username: string }) =>
  p.displayName ?? `@${p.username}`;

function Count({
  value,
  label,
  list,
  accountId,
}: {
  value: number;
  label: string;
  list?: PeopleList;
  accountId: string;
}) {
  const content = (
    <View style={{ alignItems: 'center' }}>
      <Text variant="titleSm">{String(value)}</Text>
      <Text variant="bodySm" tone="inkMuted">
        {label}
      </Text>
    </View>
  );
  if (!list) return <View style={{ flex: 1 }}>{content}</View>;
  return (
    <Pressable
      style={{ flex: 1 }}
      accessibilityRole="button"
      accessibilityLabel={`${value} ${label}`}
      onPress={() =>
        router.push({ pathname: '/social/personas/[id]', params: { id: accountId, lista: list } })
      }
    >
      {content}
    </Pressable>
  );
}

/** Foto de perfil grande, o iniciales si no hay (SOC-01). */
export function ProfileAvatar({
  name,
  photo,
  verified,
}: {
  name: string;
  photo: string | null;
  verified?: boolean;
}) {
  return (
    <Avatar
      name={name}
      large
      verified={verified}
      photo={photo ? <MediaImage id={photo} style={{ flex: 1 }} /> : null}
    />
  );
}

/** Foto, recuentos, nombre, biografía y enlace (m-soc-perfil, m-soc-perfil-ajeno, SOC-01). */
export function ProfileHeader({
  profile,
  children,
}: {
  profile: SocialProfile;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const name = nameOf(profile);
  const lists = !profile.locked;
  return (
    <View style={{ gap: space[3] }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[4] }}>
        <ProfileAvatar name={name} photo={profile.photo} verified={profile.verified} />
        <Count
          value={profile.counts.posts}
          label={t('social.posts')}
          accountId={profile.accountId}
        />
        <Count
          value={profile.counts.followers}
          label={t('social.followers')}
          list={lists ? 'seguidores' : undefined}
          accountId={profile.accountId}
        />
        <Count
          value={profile.counts.following}
          label={t('social.following')}
          list={lists ? 'seguidos' : undefined}
          accountId={profile.accountId}
        />
      </View>
      <View style={{ gap: space[1] }}>
        <Text variant="titleSm">{name}</Text>
        {profile.bio ? <Text tone="inkMuted">{profile.bio}</Text> : null}
        {profile.link ? (
          <Text variant="bodySm" tone="inkMuted" selectable>
            {profile.link.replace(/^https:\/\//, '')}
          </Text>
        ) : null}
      </View>
      {children}
    </View>
  );
}

/** Publicaciones, Reels y Etiquetas (SOC-04, SOC-05). Etiquetas llega con t025. */
export function ProfileTabs({ profile }: { profile: SocialProfile }) {
  const { t } = useTranslation();
  const [tab, setTab] = useState('posts');
  const { accountId } = profile;
  const load = useCallback(
    (cursor: string | null) =>
      tab === 'reels' ? postsApi.reelsOf(accountId, cursor) : postsApi.byAuthor(accountId, cursor),
    [accountId, tab],
  );
  if (profile.locked) {
    return (
      <EmptyState icon="candado" title={t('social.privateTitle')} text={t('social.privateText')} />
    );
  }
  return (
    <>
      <ModeSwitcher
        modes={[
          { key: 'posts', label: t('social.postsTab') },
          { key: 'reels', label: t('social.reelsTab') },
          { key: 'tags', label: t('social.tagsTab') },
        ]}
        active={tab}
        onChange={setTab}
      />
      {tab !== 'tags' ? (
        <PostList
          key={tab}
          grid
          load={load}
          empty={{ title: t('social.noPosts'), text: t('social.noPostsText') }}
        />
      ) : (
        <EmptyState icon="galeria" title={t('social.noPosts')} text={t('social.noPostsText')} />
      )}
    </>
  );
}
