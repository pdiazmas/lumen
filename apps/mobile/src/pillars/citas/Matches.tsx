import type { DatingProfile, Match } from '@lumen/contracts';
import { Button, EmptyState, SecurityAlert, Text, space } from '@lumen/ui';
import { Redirect, router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { ConversationRow } from '@/features/messaging/ConversationRow';
import type { ChatRow } from '@/messaging/store';
import { useMessagingData } from '@/messaging/state';
import { ListSection } from '@/shell/ListSection';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useNeedsVerification, VerifyScreen } from '@/shell/VerifyFirst';
import { citasApi } from './api';
import { CitasAvatar } from './CitasMedia';
import { nameOf } from './ProfileView';
import { HorizontalRow } from '@/shell/HorizontalRow';

/** Fila de matches: cada uno abre su pantalla de match, con su pregunta y sus opciones. */
function MatchStrip({ matches }: { matches: Match[] }) {
  const { t } = useTranslation();
  return (
    <HorizontalRow gap={space[4]}>
      {matches.map(({ profile }) => {
        const name = nameOf(profile);
        return (
          <Pressable
            key={profile.accountId}
            accessibilityRole="button"
            accessibilityLabel={t('citas.openMatch', { name })}
            onPress={() => router.push(`/citas/match/${profile.accountId}`)}
            style={{ alignItems: 'center', gap: space[1] }}
          >
            <CitasAvatar profile={profile} name={name} large story />
            <Text variant="bodySm">{name}</Text>
          </Pressable>
        );
      })}
    </HorizontalRow>
  );
}

function ChatSection({
  title,
  chats,
  profiles,
}: {
  title: string;
  chats: ChatRow[];
  profiles: ReadonlyMap<string, DatingProfile>;
}) {
  // Como en la fila de matches: su foto y su nombre de Citas, no los de su cuenta de LUMEN.
  const person = (id: string) => {
    const profile = profiles.get(id);
    if (!profile) return undefined;
    const name = nameOf(profile);
    return { name, avatar: <CitasAvatar profile={profile} name={name} /> };
  };
  if (!chats.length) return null;
  return (
    <ListSection title={title}>
      {chats.map((c, i) => (
        <ConversationRow
          key={c.peerId}
          conversation={c}
          person={person(c.peerId)}
          last={i === chats.length - 1}
        />
      ))}
    </ListSection>
  );
}

const loadMatches = async () => {
  // La lista enseña los más recientes; los ids, todos: un chat antiguo sigue saliendo.
  const [list, { accountIds, suspended }] = await Promise.all([
    citasApi.matches(),
    citasApi.matchIds(),
  ]);
  return { ...list, ids: new Set([...accountIds, ...suspended]) };
};

/**
 * Matches (m-cit-matches): todos tus matches y sus chats cifrados de Citas, separados en «Tu turno»
 * y «Su turno», y cuántas personas te han dado like (CIT-10).
 */
export default function MatchesScreen() {
  const { t } = useTranslation();
  const { data, failed, missing, reload } = useFocusedResource(loadMatches);
  const chats = useMessagingData((runtime) => runtime.conversations('dating'));
  const unverified = useNeedsVerification(missing);
  if (unverified) {
    return (
      <VerifyScreen
        title={t('citas.matchesTitle')}
        leading={<BackButton />}
        text={t('citas.welcomeText')}
        back="/citas/matches"
      />
    );
  }
  // Sin perfil o retirado: la portada dice qué hacer.
  if (missing) return <Redirect href="/citas" />;
  const profiles = new Map(data?.matches.map(({ profile }) => [profile.accountId, profile]));
  const mine = (chats ?? []).filter((c) => data?.ids.has(c.peerId));
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
      header={<ScreenHeader title={t('citas.matchesTitle')} leading={<BackButton />} />}
    >
      {data && data.matches.length ? <MatchStrip matches={data.matches} /> : null}
      <ChatSection
        title={t('citas.yourTurn')}
        chats={mine.filter((c) => !c.last.mine)}
        profiles={profiles}
      />
      <ChatSection
        title={t('citas.theirTurn')}
        chats={mine.filter((c) => c.last.mine)}
        profiles={profiles}
      />
      {data?.likesReceived ? (
        <SecurityAlert
          tone="info"
          title={t('citas.likesReceivedTitle')}
          text={t('citas.likesReceived', { count: data.likesReceived })}
          actions={
            <Button
              label={t('citas.open')}
              variant="secondary"
              small
              onPress={() => router.push('/citas/likes')}
            />
          }
        />
      ) : null}
      {data && !data.matches.length ? (
        <EmptyState icon="citas" title={t('citas.noMatches')} text={t('citas.noMatchesText')} />
      ) : null}
    </Screen>
  );
}
