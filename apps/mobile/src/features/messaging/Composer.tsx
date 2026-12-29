import { MAX_TEXT_LENGTH } from '@lumen/contracts';
import { Button, StatusText, IconButton, SecurityAlert, Text, TextField, space } from '@lumen/ui';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, View } from 'react-native';
import { ActionError } from '@/api/actionError';
import { useAction } from '@/api/useAction';
import { useCall } from '@/calls/useCall';
import { isOffensive } from '@/messaging/offensive';
import type { OutgoingFile } from '@/messaging/runtime';
import { isUntrusted, NotSentError, sendErrorKey } from '@/messaging/sendFailure';
import { useChangedIdentity, usePeerNotice } from '@/messaging/state';
import type { StoredMessage } from '@/messaging/store';
import { takeChatDraft } from '@/shell/chatDraft';
import { onEnter } from '@/shell/webKeyboard';
import { useBodyText } from './bodyText';
import type { ChatScope } from './ChatSettingsScreen';
import { OffensiveWarning } from './OffensiveWarning';
import { usePeerName } from './usePeerName';
import { VoiceRecorder } from './VoiceRecorder';

/** Qué está haciendo el campo de texto: escribir, responder a un mensaje o editar uno propio. */
export type Draft =
  | { kind: 'new' }
  | { kind: 'reply'; target: StoredMessage }
  | { kind: 'edit'; target: StoredMessage };

/** Cada cuánto se guarda lo que se está escribiendo, por si el sistema cierra la app. */
const DRAFT_SAVE_MS = 1_000;

const below = (above: string, text: string) => (above.trim() ? `${above}\n\n${text}` : text);

/**
 * El texto del campo. Se guarda como borrador del chat y se recupera al volver; responder no lo
 * toca, y editar un mensaje lo aparta hasta que se termina.
 */
function useDraftText({ runtime, peerId, mode }: ChatScope, draft: Draft) {
  const [text, setText] = useState('');
  const latest = useRef('');
  const aside = useRef<string | null>(null);
  // Hasta leer lo guardado no se guarda nada: un campo recién montado lo borraría.
  const loaded = useRef(false);
  /** Hay un texto preparado puesto antes de leer lo guardado. */
  const prepared = useRef(false);
  const write = useCallback((value: string) => {
    latest.current = value;
    setText(value);
  }, []);

  // Si se borra el chat, lo que se estaba escribiendo se va con él (R6B-03).
  const forgotten = useRef(runtime.timesForgotten(peerId, mode));
  const clearIfForgotten = useCallback(() => {
    const times = runtime.timesForgotten(peerId, mode);
    if (times === forgotten.current) return;
    forgotten.current = times;
    aside.current = null;
    write('');
  }, [runtime, peerId, mode, write]);
  useEffect(() => runtime.subscribe(clearIfForgotten), [runtime, clearIfForgotten]);

  // Si se está editando un mensaje, el borrador es lo que se había apartado.
  const save = useCallback(() => {
    clearIfForgotten();
    if (!loaded.current) return;
    void runtime.saveDraft(peerId, mode, aside.current ?? latest.current).catch(() => undefined);
  }, [runtime, peerId, mode, clearIfForgotten]);

  useEffect(() => {
    void runtime.draft(peerId, mode).then((saved) => {
      loaded.current = true;
      const typed = latest.current;
      if (!saved || (typed && !prepared.current)) return;
      write(saved.includes(typed) ? saved : below(saved, typed));
    });
    return save;
  }, [runtime, peerId, mode, write, save]);

  useEffect(() => {
    const timer = setTimeout(save, DRAFT_SAVE_MS);
    return () => clearTimeout(timer);
  }, [text, save]);

  useEffect(() => {
    if (draft.kind === 'edit' && draft.target.body.kind === 'text') {
      aside.current ??= latest.current;
      write(draft.target.body.text);
    } else if (aside.current !== null) {
      write(aside.current);
      aside.current = null;
    }
  }, [draft, write]);

  // Otra pantalla puede dejar un texto preparado (el plan de una cita): se pone, sin enviarlo, detrás
  // de lo que se estuviera escribiendo.
  useFocusEffect(
    useCallback(() => {
      const offered = takeChatDraft(peerId);
      if (!offered || latest.current.includes(offered)) return;
      prepared.current = !loaded.current;
      write(below(latest.current, offered));
    }, [peerId, write]),
  );
  return { text, write, latest };
}

/**
 * El aviso de seguridad que toca, encima del campo. Solo uno cada vez, el más grave primero: en un
 * móvil pequeño, tres juntos no dejaban ver la conversación.
 */
function PeerNotices({
  runtime,
  peerId,
  mode,
  changed,
  onAccept,
}: ChatScope & { changed: string | null; onAccept: () => void }) {
  const { t } = useTranslation();
  const unreadable = usePeerNotice('unreadableFrom', peerId);
  const newDevice = usePeerNotice('newDeviceOf', peerId);
  const editUndone = usePeerNotice('editUndoneIn', peerId);
  const name = usePeerName(changed ?? peerId);
  const accept = useAction(async (accountId: string) => {
    await runtime.acceptIdentity(accountId).catch((error: unknown) => {
      // Ya no es la que se comprobó: aceptar otra sin mirarla no vale.
      throw isUntrusted(error) ? new ActionError('messages.identityChangedAgain') : error;
    });
    onAccept();
  });
  // Lo primero que ofrece un aviso de seguridad es comprobarlo, no saltárselo (UI2-05).
  const verify = (
    <Button
      label={t('messages.verify')}
      variant="secondary"
      small
      onPress={() =>
        router.push({
          pathname: '/mensajes/verificar/[id]',
          params: { id: changed ?? peerId, modo: mode },
        })
      }
    />
  );
  if (changed)
    return (
      <SecurityAlert
        tone="warning"
        title={t('messages.identityChanged', { name })}
        text={t('messages.identityChangedText')}
        actions={
          <>
            {verify}
            <Button
              label={t('messages.accept')}
              small
              loading={accept.busy}
              onPress={() => void accept.run(changed)}
            />
            <StatusText message={accept.error} />
          </>
        }
      />
    );
  // Un mensaje perdido en este móvil se dice, para pedir que lo reenvíen. Un dispositivo nuevo
  // tampoco bloquea nada: avisa de que alguien más lee la conversación (SEG-44).
  const [notice, key] = unreadable
    ? (['unreadableFrom', 'unreadable'] as const)
    : editUndone
      ? (['editUndoneIn', 'editUndone'] as const)
      : newDevice
        ? (['newDeviceOf', 'newDevice'] as const)
        : [null, null];
  if (!notice) return null;
  return (
    <SecurityAlert
      tone="warning"
      title={t(`messages.${key}`, { name })}
      text={t(`messages.${key}Text`)}
      actions={
        <>
          {notice === 'newDeviceOf' ? verify : null}
          <Button
            label={t('messages.understood')}
            variant="secondary"
            small
            onPress={() => void runtime.dismissNotice(notice, peerId)}
          />
        </>
      }
    />
  );
}

interface ComposerProps extends ChatScope {
  /** Miembros, si es un grupo: el cambio de identidad de uno no impide escribir a los demás. */
  members?: string[];
  draft: Draft;
  onDraftDone: () => void;
  /** Ha salido algo: la conversación baja hasta ello. */
  onSent: () => void;
  onAttach: () => void;
  sendFile: (pick: () => Promise<OutgoingFile | null>) => Promise<void>;
  /** Uno para todo lo que se manda desde el chat: enviar otra cosa quita el anterior. */
  error: string | null;
  onError: (error: string | null) => void;
}

/** El pie del chat: avisos, respuesta o edición en curso, campo de texto y nota de voz. */
export function Composer({
  members,
  draft,
  onDraftDone,
  onSent,
  onAttach,
  sendFile,
  error,
  onError,
  ...scope
}: ComposerProps) {
  const { runtime, peerId, mode } = scope;
  const { t } = useTranslation();
  const bodyText = useBodyText();
  const name = usePeerName(peerId);
  const author = usePeerName(draft.kind === 'reply' ? draft.target.senderId : peerId);
  const { text, write: setText, latest } = useDraftText(scope, draft);
  const [recording, setRecording] = useState(false);
  // iOS no encoge un campo de varias líneas al vaciarlo: tras enviar se monta de nuevo, con el foco.
  const [sent, setSent] = useState(0);
  const [warned, setWarned] = useState(false);
  /**
   * El campo se vacía al pulsar, así se puede seguir escribiendo mientras sale. Lo que el servidor
   * rechaza se queda en el chat como «No enviado»; lo que no llega ni a guardarse vuelve al campo.
   */
  const send = async (anyway = false) => {
    onError(null);
    const value = latest.current.trim();
    if (!value) return;
    if (!anyway && runtime.rules(mode).screenOffensive && isOffensive(value)) {
      setWarned(true);
      return;
    }
    setWarned(false);
    const done = () => {
      setSent((n) => n + 1);
      onDraftDone();
    };
    try {
      if (draft.kind === 'edit') {
        await runtime.edit(draft.target, value);
        done();
        return;
      }
      const replyTo = draft.kind === 'reply' ? draft.target.id : undefined;
      const sending = runtime.sendText(peerId, mode, value, replyTo);
      setText('');
      onSent();
      done();
      await sending;
    } catch (error) {
      onError(t(sendErrorKey(error), { name }));
      if (draft.kind !== 'edit' && !(error instanceof NotSentError)) {
        setText([value, latest.current].filter(Boolean).join('\n'));
      }
    }
  };
  const changed = useChangedIdentity(members ?? [peerId]);
  const blocked = !!changed && !members;

  const inCall = !!useCall().call;

  if (recording) {
    return (
      <VoiceRecorder
        onCancel={() => setRecording(false)}
        onSend={(file) => {
          setRecording(false);
          void sendFile(async () => file);
        }}
      />
    );
  }
  return (
    <View style={{ gap: space[2] }}>
      {draft.kind !== 'new' ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
          <View style={{ flex: 1 }}>
            <Text variant="caption" tone="inkMuted">
              {draft.kind === 'edit'
                ? t('messages.editing')
                : draft.target.mine
                  ? t('messages.replyingToYou')
                  : t('messages.replyingTo', { name: author })}
            </Text>
            <Text variant="bodySm" numberOfLines={1}>
              {bodyText(draft.target.body)}
            </Text>
          </View>
          <IconButton icon="cerrar" label={t('messages.cancel')} onPress={onDraftDone} />
        </View>
      ) : null}
      <PeerNotices
        runtime={runtime}
        peerId={peerId}
        mode={mode}
        changed={changed}
        // Aceptada la identidad, el «no se ha enviado» de antes ya no viene a cuento.
        onAccept={() => onError(null)}
      />
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space[2] }}>
        {draft.kind === 'edit' ? null : (
          <IconButton
            icon="anadir"
            label={t('messages.attach')}
            disabled={blocked}
            onPress={onAttach}
          />
        )}
        <View style={{ flex: 1 }}>
          <TextField
            key={sent}
            autoFocus={sent > 0}
            pill
            label={t('messages.compose')}
            value={text}
            onChangeText={setText}
            maxLength={MAX_TEXT_LENGTH}
            multiline
            onKeyPress={onEnter(() => void send())}
            editable={!blocked}
          />
        </View>
        {text.trim() || draft.kind === 'edit' ? (
          <IconButton
            icon="enviar"
            label={t('messages.send')}
            filled
            disabled={!text.trim() || blocked}
            onPress={() => void send()}
          />
        ) : (
          <IconButton
            icon="microfono"
            label={t('messages.record')}
            filled
            disabled={blocked}
            onPress={() =>
              // En iOS, grabar otra cosa le quitaría el micrófono a la llamada (R6A-01).
              inCall ? Alert.alert(t('calls.finishFirst')) : setRecording(true)
            }
          />
        )}
      </View>
      {warned ? (
        <OffensiveWarning onEdit={() => setWarned(false)} onSend={() => void send(true)} />
      ) : null}
      <StatusText message={error} />
    </View>
  );
}
