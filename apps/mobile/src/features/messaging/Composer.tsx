import { MAX_TEXT_LENGTH } from '@lumen/contracts';
import { Button, ErrorText, IconButton, SecurityAlert, Text, TextField, space } from '@lumen/ui';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { isOffensive } from '@/messaging/offensive';
import type { OutgoingFile } from '@/messaging/runtime';
import { sendErrorKey } from '@/messaging/sendError';
import { useChangedIdentity, usePeerNotice } from '@/messaging/state';
import type { StoredMessage } from '@/messaging/store';
import { takeChatDraft } from '@/shell/chatDraft';
import { useBodyText } from './bodyText';
import type { ChatScope } from './ChatSettingsScreen';
import { usePeerName } from './usePeerName';
import { VoiceRecorder } from './VoiceRecorder';

/** Qué está haciendo el campo de texto: escribir, responder a un mensaje o editar uno propio. */
export type Draft =
  | { kind: 'new' }
  | { kind: 'reply'; target: StoredMessage }
  | { kind: 'edit'; target: StoredMessage };

/** Cada cuánto se guarda lo que se está escribiendo, por si el sistema cierra la app. */
const DRAFT_SAVE_MS = 1_000;

/**
 * El texto del campo. Se guarda como borrador del chat y se recupera al volver; responder no lo
 * toca, y editar un mensaje lo aparta hasta que se termina.
 */
function useDraftText({ runtime, peerId }: ChatScope, draft: Draft) {
  const [text, setText] = useState('');
  const latest = useRef('');
  const aside = useRef<string | null>(null);
  // Hasta leer lo guardado no se guarda nada: un campo recién montado lo borraría.
  const loaded = useRef(false);
  const write = useCallback((value: string) => {
    latest.current = value;
    setText(value);
  }, []);

  // Si se está editando un mensaje, el borrador es lo que se había apartado.
  const save = useCallback(() => {
    if (!loaded.current) return;
    void runtime.saveDraft(peerId, aside.current ?? latest.current).catch(() => undefined);
  }, [runtime, peerId]);

  useEffect(() => {
    void runtime.draft(peerId).then((saved) => {
      loaded.current = true;
      if (saved && !latest.current) write(saved);
    });
    return save;
  }, [runtime, peerId, write, save]);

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

  // Otra pantalla puede dejar un texto preparado (el plan de una cita): se pone, sin enviarlo.
  useFocusEffect(
    useCallback(() => {
      const offered = takeChatDraft(peerId);
      if (offered) write(offered);
    }, [peerId, write]),
  );
  return [text, write] as const;
}

/**
 * El aviso de seguridad que toca, encima del campo. Solo uno cada vez, el más grave primero: en un
 * móvil pequeño, tres juntos no dejaban ver la conversación.
 */
function PeerNotices({
  runtime,
  peerId,
  changed,
  onAccept,
}: Pick<ChatScope, 'runtime' | 'peerId'> & { changed: string | null; onAccept: () => void }) {
  const { t } = useTranslation();
  const unreadable = usePeerNotice('unreadableFrom', peerId);
  const newDevice = usePeerNotice('newDeviceOf', peerId);
  const name = usePeerName(changed ?? peerId);
  if (changed)
    return (
      <SecurityAlert
        tone="warning"
        title={t('messages.identityChanged', { name })}
        text={t('messages.identityChangedText')}
        actions={
          <Button
            label={t('messages.accept')}
            small
            onPress={() => {
              onAccept();
              void runtime.acceptIdentity(changed).catch(() => undefined);
            }}
          />
        }
      />
    );
  // Un mensaje perdido en este móvil se dice, para pedir que lo reenvíen. Un dispositivo nuevo
  // tampoco bloquea nada: avisa de que alguien más lee la conversación (SEG-44).
  const notice = unreadable ? 'unreadableFrom' : newDevice ? 'newDeviceOf' : null;
  if (!notice) return null;
  const key = unreadable ? 'unreadable' : 'newDevice';
  return (
    <SecurityAlert
      tone="warning"
      title={t(`messages.${key}`, { name })}
      text={t(`messages.${key}Text`)}
      actions={
        <Button
          label={t('messages.understood')}
          variant="secondary"
          small
          onPress={() => void runtime.dismissNotice(notice, peerId)}
        />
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
  error: string | null;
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
  ...scope
}: ComposerProps) {
  const { runtime, peerId, mode } = scope;
  const { t } = useTranslation();
  const bodyText = useBodyText();
  const name = usePeerName(peerId);
  const author = usePeerName(draft.kind === 'reply' ? draft.target.senderId : peerId);
  const [text, setText] = useDraftText(scope, draft);
  const [recording, setRecording] = useState(false);
  // iOS no encoge un campo de varias líneas al vaciarlo: tras enviar se monta de nuevo, con el foco.
  const [sent, setSent] = useState(0);
  const [warned, setWarned] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const send = useAction(async (anyway: boolean = false) => {
    setSendError(null);
    const value = text.trim();
    if (!anyway && runtime.rules(mode).screenOffensive && isOffensive(value)) {
      setWarned(true);
      return;
    }
    setWarned(false);
    try {
      if (draft.kind === 'edit') await runtime.edit(draft.target, value);
      else
        await runtime.sendText(
          peerId,
          mode,
          value,
          draft.kind === 'reply' ? draft.target.id : undefined,
        );
    } catch (error) {
      // El texto se queda en el campo y se dice por qué no ha salido.
      setSendError(t(sendErrorKey(error), { name }));
      return;
    }
    if (draft.kind !== 'edit') {
      setText('');
      onSent();
    }
    setSent((n) => n + 1);
    onDraftDone();
  });
  const changed = useChangedIdentity(members ?? [peerId]);
  const blocked = !!changed && !members;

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
        changed={changed}
        // Aceptada la identidad, el «no se ha enviado» de antes ya no viene a cuento.
        onAccept={() => setSendError(null)}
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
            editable={!blocked}
          />
        </View>
        {text.trim() || draft.kind === 'edit' ? (
          <IconButton
            icon="enviar"
            label={t('messages.send')}
            filled
            // Mientras sale, el botón se ve apagado: con mala red el envío puede tardar.
            disabled={send.busy || !text.trim() || blocked}
            onPress={() => void send.run(false)}
          />
        ) : (
          <IconButton
            icon="microfono"
            label={t('messages.record')}
            filled
            disabled={blocked}
            onPress={() => setRecording(true)}
          />
        )}
      </View>
      {warned ? (
        <SecurityAlert
          title={t('messages.offensiveTitle')}
          text={t('messages.offensiveText')}
          actions={
            <>
              <Button
                label={t('messages.offensiveEdit')}
                variant="solid"
                small
                onPress={() => setWarned(false)}
              />
              <Button
                label={t('messages.offensiveSend')}
                variant="secondary"
                small
                onPress={() => void send.run(true)}
              />
            </>
          }
        />
      ) : null}
      {(sendError ?? error) ? <ErrorText>{(sendError ?? error)!}</ErrorText> : null}
    </View>
  );
}
