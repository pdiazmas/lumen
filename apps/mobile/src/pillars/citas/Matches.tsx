import type { DatingProfile, Match } from '@lumen/contracts';
import { Badge, Button, EmptyState, ListItem, SecurityAlert, Text, space } from '@lumen/ui';
import { Redirect, router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useMemo } from 'react';
import { Pressable } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { ConversationRow } from '@/features/messaging/ConversationRow';
import type { ChatRow } from '@/messaging/store';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessagingData } from '@/messaging/state';
import { ListSection } from '@/shell/ListSection';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useNeedsVerification, VerifyScreen } from '@/shell/VerifyFirst';
import { citasApi } from './api';
import { loadMatchIds } from './chatRules';
import { CitasAvatar } from './CitasMedia';
import { ImproveProfile } from './ImproveProfile';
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
  fresh = [],
  chats = [],
  profiles,
}: {
  title: string;
  chats?: ChatRow[];
  /** Matches a los que nadie ha escrito aún, con su pregunta: detrás de quien espera respuesta. */
  fresh?: Match[];
  profiles: ReadonlyMap<string, DatingProfile>;
}) {
  // Como en la fila de matches: su foto y su nombre de Citas, no los de su cuenta de LUMEN.
  const { t } = useTranslation();
  const person = (id: string) => {
    const profile = profiles.get(id);
    if (!profile) return undefined;
    const name = nameOf(profile);
    return { name, avatar: <CitasAvatar profile={profile} name={name} /> };
  };
  if (!chats.length && !fresh.length) return null;
  return (
    <ListSection title={title}>
      {chats.map((c, i) => (
        <ConversationRow
          key={c.peerId}
          conversation={c}
          person={person(c.peerId)}
          last={!fresh.length && i === chats.length - 1}
        />
      ))}
      {fresh.map((match, i) => {
        const { profile } = match;
        return (
          <ListItem
            key={profile.accountId}
            leading={<CitasAvatar profile={profile} name={nameOf(profile)} />}
            title={nameOf(profile)}
            subtitle={profile.opener ?? t('citas.writeFirst')}
            trailing={isNew(match) ? <Badge label={t('citas.newMatch')} /> : undefined}
            last={i === fresh.length - 1}
            onPress={() => router.push(`/citas/match/${profile.accountId}`)}
          />
        );
      })}
    </ListSection>
  );
}

const loadMatches = async () => {
  // La lista enseña los más recientes; los ids, todos: un chat antiguo sigue saliendo.
  const [list, { accountIds, suspended }] = await Promise.all([citasApi.matches(), loadMatchIds()]);
  return { ...list, ids: new Set(accountIds), suspended: suspended.length };
};

const DAY_MS = 24 * 3600_000;
/** Un match sin mensajes es nuevo una semana; después pasa a «Aún no habéis hablado». */
const NEW_DAYS = 7;
const isNew = ({ matchedAt }: Match) => Date.now() - Date.parse(matchedAt) < NEW_DAYS * DAY_MS;

/** Los chats de Citas y los matches que parecen sin hablar solo porque su chat está oculto. */
const readChats = (matches: Match[]) => async (runtime: MessagingRuntime) => {
  const [chats, hidden] = await Promise.all([
    runtime.conversations('dating'),
    Promise.all(
      matches.map(async ({ profile: { accountId } }) =>
        (await runtime.isHidden(accountId, 'dating')) ? [accountId] : [],
      ),
    ),
  ]);
  return { chats, hidden: new Set(hidden.flat()) };
};

/**
 * Matches (m-cit-matches): todos tus matches y sus chats cifrados de Citas, separados en «Tu turno»
 * y «Su turno», y cuántas personas te han dado like (CIT-10).
 */
export default function MatchesScreen() {
  const { t } = useTranslation();
  const { data, failed, missing, reload } = useFocusedResource(loadMatches);
  // Con una función nueva en cada pintado se volvería a leer sin fin.
  const read = useMemo(() => readChats(data?.matches ?? []), [data]);
  const local = useMessagingData(read, { keep: true });
  const chats = local?.chats;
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
  const talked = new Set(chats?.map((c) => c.peerId));
  // Sin chat en este aparato (la web) no se sabe a quién se ha escrito ya.
  const silent = local
    ? (data?.matches ?? []).filter(
        ({ profile: { accountId } }) => !talked.has(accountId) && !local.hidden.has(accountId),
      )
    : [];
  // Sin conexión no se sabe si siguen siendo matches: se enseñan los chats de este móvil.
  const offline = failed && !data && !!chats?.length;
  const mine = (chats ?? []).filter((c) => (data ? data.ids.has(c.peerId) : offline));
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data && !offline}
      stale={failed && (!!data || offline)}
      loading={!data && !failed}
      header={<ScreenHeader title={t('citas.matchesTitle')} leading={<BackButton />} />}
    >
      {data && data.matches.length ? <MatchStrip matches={data.matches} /> : null}
      <ChatSection
        title={t('citas.yourTurn')}
        fresh={silent.filter(isNew)}
        chats={mine.filter((c) => !c.last.mine)}
        profiles={profiles}
      />
      <ChatSection
        title={t('citas.theirTurn')}
        chats={mine.filter((c) => c.last.mine)}
        profiles={profiles}
      />
      <ChatSection
        title={t('citas.notYetTalked')}
        fresh={silent.filter((m) => !isNew(m))}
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
      {data?.suspended ? (
        <ListItem
          title={t('citas.matchesPaused', { count: data.suspended })}
          subtitle={t('citas.matchesPausedText', { count: data.suspended })}
          chevron
          last
          onPress={() => router.push('/citas/terminados')}
        />
      ) : null}
      {data && !data.matches.length && !data.suspended ? (
        <EmptyState
          icon="citas"
          title={t('citas.noMatches')}
          text={t('citas.noMatchesText')}
          action={<ImproveProfile />}
        />
      ) : null}
    </Screen>
  );
}
