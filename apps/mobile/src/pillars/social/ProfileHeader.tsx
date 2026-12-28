import type { SocialProfile } from '@lumen/contracts';
import {
  Avatar,
  Badge,
  EmptyState,
  Icon,
  Text,
  VerifiedBadge,
  space,
  useTheme,
  fontFamily,
} from '@lumen/ui';
import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { refreshVisible } from '@/api/visible';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { discoveryApi, postsApi, type PeopleList } from './api';
import { IconTabs } from './IconTabs';
import { MediaImage } from './MediaImage';
import { PostList } from './PostList';
import { nameOf } from './profileName';
import { RepostList } from './RepostList';
import { useCompactNumber } from '@/shell/useCompactNumber';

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
  const compact = useCompactNumber();
  const content = (
    <View style={{ alignItems: 'center', justifyContent: 'center', minHeight: 44 }}>
      <Text variant="titleSm" style={{ fontFamily: fontFamily('sans', '700'), fontSize: 18 }}>
        {compact(value)}
      </Text>
      <Text
        variant="bodySm"
        tone="inkMuted"
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
      >
        {label}
      </Text>
    </View>
  );
  if (!list) return <View style={COUNT}>{content}</View>;
  return (
    <Pressable
      style={COUNT}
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

/** Foto, recuentos, nombre, biografía y enlace (m-soc-perfil, m-soc-perfil-ajeno, SOC-01). */
export function ProfileHeader({
  profile,
  children,
}: {
  profile: SocialProfile;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const { skin } = useTheme();
  const name = nameOf(profile);
  const lists = !profile.locked;
  const { link } = profile;
  return (
    <View style={{ gap: space[3], paddingTop: space[1] }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[4] }}>
        <Avatar
          name={name}
          size={AVATAR}
          photo={profile.photo ? <MediaImage id={profile.photo} poster style={FILL} /> : null}
        />
        <View style={{ flex: 1, flexDirection: 'row', gap: space[2] }}>
          <Count
            value={profile.counts.posts}
            label={t('social.count.posts', { count: profile.counts.posts })}
            accountId={profile.accountId}
          />
          <Count
            value={profile.counts.followers}
            label={t('social.count.followers', { count: profile.counts.followers })}
            list={lists ? 'seguidores' : undefined}
            accountId={profile.accountId}
          />
          <Count
            value={profile.counts.following}
            label={t('social.count.following', { count: profile.counts.following })}
            list={lists ? 'seguidos' : undefined}
            accountId={profile.accountId}
          />
        </View>
      </View>
      <View style={{ gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[1] }}>
          <Text variant="label" numberOfLines={1} style={{ fontSize: 14, flexShrink: 1 }}>
            {name}
          </Text>
          {profile.verified ? <VerifiedBadge size={14} label={t('social.verified')} /> : null}
        </View>
        {profile.aiAccount ? <Badge label={t('social.aiAccountBadge')} /> : null}
        {profile.bio ? <Text style={{ fontSize: 14, lineHeight: 20 }}>{profile.bio}</Text> : null}
        {link ? (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={link.replace(/^https:\/\//, '')}
            onPress={() => void Linking.openURL(link).catch(() => undefined)}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space[1],
              alignSelf: 'flex-start',
              maxWidth: '100%',
              minHeight: 32,
            }}
          >
            <Icon name="enlace" size={14} color={skin?.link} />
            <Text
              variant="label"
              numberOfLines={1}
              style={{ fontSize: 14, color: skin?.link, flexShrink: 1 }}
            >
              {link.replace(/^https:\/\//, '')}
            </Text>
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

const AVATAR = 88;
/** Cada recuento ocupa lo que mide su palabra: a partes iguales, «publicaciones» no cabía. */
const COUNT = { flexGrow: 1, flexShrink: 1 } as const;
const FILL = { width: '100%', height: '100%' } as const;

const GRIDS = { posts: postsApi.byAuthor, reels: postsApi.reelsOf, tags: discoveryApi.tagged };
type Tab = keyof typeof GRIDS | 'reposts';

function ProfileGrid({
  accountId,
  tab,
  round,
}: {
  accountId: string;
  tab: keyof typeof GRIDS;
  round: number;
}) {
  const { t } = useTranslation();
  const load = useCallback(
    (cursor: string | null) => GRIDS[tab](accountId, cursor),
    [accountId, tab],
  );
  return (
    <PostList
      grid
      refreshOnFocus
      round={round}
      load={load}
      empty={{ title: t('social.noPosts'), text: t('social.noPostsText') }}
    />
  );
}

/** Tirar para recargar un perfil: su cabecera, sus destacadas y, con `round`, la cuadrícula. */
export function useProfileRefresh() {
  const [round, setRound] = useState(0);
  const refresh = useCallback(() => {
    setRound((n) => n + 1);
    return refreshVisible();
  }, []);
  return { round, refresh };
}

/** Publicaciones, Reels, Etiquetas y Reposts (SOC-04, SOC-05, SOC-14, SOC-30). */
export function ProfileTabs({ profile, round }: { profile: SocialProfile; round: number }) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<Tab>('posts');
  const { accountId } = profile;
  if (profile.locked) {
    return (
      <EmptyState icon="candado" title={t('social.privateTitle')} text={t('social.privateText')} />
    );
  }
  return (
    <>
      <IconTabs<Tab>
        tabs={[
          { key: 'posts', icon: 'grid', label: t('social.postsTab') },
          { key: 'reels', icon: 'video', label: t('social.reelsTab') },
          { key: 'tags', icon: 'tag', label: t('social.tagsTab') },
          { key: 'reposts', icon: 'refresh', label: t('social.repostsTab') },
        ]}
        active={tab}
        onChange={setTab}
      />
      {tab === 'reposts' ? (
        <RepostList key={round} accountId={accountId} />
      ) : (
        <ProfileGrid key={tab} accountId={accountId} tab={tab} round={round} />
      )}
    </>
  );
}
