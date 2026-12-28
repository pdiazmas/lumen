import type { DatingProfile, Match as MatchView } from '@lumen/contracts';
import {
  Button,
  Card,
  IconButton,
  Text,
  TextField,
  space,
  StatusText,
  SheetGroup,
} from '@lumen/ui';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { ApiError } from '@/api/client';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { OffensiveWarning } from '@/features/messaging/OffensiveWarning';
import { isOffensive } from '@/messaging/offensive';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessaging, useMessagingData } from '@/messaging/state';
import { BackButton } from '@/shell/BackButton';
import { useLeavePerson } from '@/shell/navigation';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { citasApi, isShut } from './api';
import { noteMatch } from './chatRules';
import { CitasAvatar } from './CitasMedia';
import { Comment } from './Comment';
import { GoneNotice } from './GoneNotice';
import { MatchOptions } from './MatchOptions';
import { DATING, openDatingChat } from './openDatingChat';
import { nameOf } from './ProfileView';
import { useLikedText } from './useLikedText';

/** Match (m-cit-match): os habéis gustado, qué le gustó y su pregunta para empezar (CIT-10, CIT-11). */
function Found({ match, me }: { match: MatchView; me: DatingProfile }) {
  const { t } = useTranslation();
  const runtime = useMessaging((s) => s.runtime);
  const likedText = useLikedText();
  const [options, setOptions] = useState(false);
  const [answer, setAnswer] = useState('');
  const [warned, setWarned] = useState(false);
  const { profile } = match;
  const name = nameOf(profile);
  const { accountId } = profile;
  const leave = useLeavePerson(accountId, '/citas/matches');
  const talking = useMessagingData(
    useCallback(
      async (messaging: MessagingRuntime) =>
        (await messaging.conversations(DATING)).some((c) => c.peerId === accountId),
      [accountId],
    ),
  );
  /** Su pregunta sirve para empezar: con la conversación en marcha, contestarla ahí la cortaría. */
  const opener = talking ? null : profile.opener;
  /** La respuesta a su pregunta es el primer mensaje del chat; sin ella, solo se abre. */
  const send = useAction(async () => {
    noteMatch(profile.accountId);
    if (runtime && opener && answer.trim()) {
      const text = t('citas.openerReply', { question: opener, answer: answer.trim() });
      await runtime.sendText(profile.accountId, DATING, text);
    }
    openDatingChat(profile.accountId);
  });
  const reply = () => (runtime && isOffensive(answer) ? setWarned(true) : void send.run());
  return (
    <Screen
      header={
        <ScreenHeader
          title=""
          leading={<BackButton />}
          actions={
            <IconButton
              icon="mas"
              label={t('citas.matchOptions', { name })}
              onPress={() => setOptions(true)}
            />
          }
        />
      }
      footer={
        <View style={{ gap: space[2] }}>
          <StatusText message={send.error} />
          {warned ? (
            <OffensiveWarning onEdit={() => setWarned(false)} onSend={() => void send.run()} />
          ) : (
            <Button
              label={t(opener ? 'citas.replyTo' : 'citas.writeTo', { name })}
              block
              loading={send.busy}
              onPress={reply}
            />
          )}
          <Button
            label={t('citas.keepDiscovering')}
            variant="ghost"
            centered
            onPress={() => router.dismissTo('/citas')}
          />
        </View>
      }
    >
      <View style={{ alignItems: 'center', gap: space[4] }}>
        <View style={{ flexDirection: 'row', gap: space[3] }}>
          <CitasAvatar profile={me} name={nameOf(me)} large />
          <CitasAvatar profile={profile} name={name} large />
        </View>
        <Text variant="displayXl" align="center" accessibilityRole="header">
          {t('citas.matchTitle')}
        </Text>
        <Text tone="inkMuted" align="center">
          {likedText(name, match.theirItem) ?? t('citas.likedYou', { name })}
        </Text>
        {match.theirComment ? (
          <Comment text={match.theirComment} variant="titleSm" align="center" />
        ) : null}
        {match.myComment ? (
          <Text variant="bodySm" tone="inkMuted" align="center">
            {t('citas.youSaid', { text: match.myComment })}
          </Text>
        ) : null}
        <Button
          label={t('citas.seeProfile', { name })}
          variant="secondary"
          small
          centered
          onPress={() => router.push(`/citas/persona/${profile.accountId}`)}
        />
      </View>
      {opener ? (
        <Card>
          <Text variant="bodySm" tone="inkMuted">
            {t('citas.openerFrom', { name })}
          </Text>
          <Text variant="titleSm">{opener}</Text>
        </Card>
      ) : null}
      {opener && runtime ? (
        <TextField
          label={t('citas.openerAnswer')}
          value={answer}
          onChangeText={(text) => {
            setAnswer(text);
            setWarned(false);
          }}
          multiline
        />
      ) : null}
      <SheetGroup>
        {options ? (
          <MatchOptions
            target={profile}
            talking={!!talking}
            onClose={() => setOptions(false)}
            onDone={leave}
          />
        ) : null}
      </SheetGroup>
    </Screen>
  );
}

/** Ruta /citas/match/[id]: carga el match; distingue «ya no existe» de «no se ha podido cargar». */
export default function MatchScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useCallback(async () => {
    const [match, status] = await Promise.all([
      citasApi.match(id).catch(async (error: unknown) => {
        if (isShut(error)) return 'shut' as const;
        // Si el match sigue y no se puede enseñar, no se dice que ya no existe.
        if (!(error instanceof ApiError && error.code === 'NOT_FOUND')) throw error;
        if ((await citasApi.matchIds()).suspended.includes(id)) return null;
        throw error;
      }),
      citasApi.status(),
    ]);
    return { match, me: status.profile };
  }, [id]);
  const { data, failed, missing, reload } = useFocusedResource(load);
  // Es quien mira quien no puede entrar: la portada dice por qué.
  if (data?.match === 'shut') return <Redirect href="/citas" />;
  if (data?.match && data.me && !missing) return <Found match={data.match} me={data.me} />;
  return (
    <Screen
      failed={failed && !missing}
      loading={!data && !failed && !missing}
      onRefresh={reload}
      header={<ScreenHeader title={t('citas.matchesTitle')} leading={<BackButton />} />}
    >
      {missing ? <GoneNotice title={t('citas.matchGone')} /> : null}
      {data && !data.match && !missing ? (
        <GoneNotice paused title={t('citas.matchPaused')} />
      ) : null}
    </Screen>
  );
}
