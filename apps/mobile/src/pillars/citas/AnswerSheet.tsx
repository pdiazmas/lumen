import {
  ANSWER_TEXT_MAX,
  contactDetailIn,
  PROMPTS,
  VOICE_ANSWER_MAX_SECONDS,
  type DatingAnswer,
  type Prompt,
} from '@lumen/contracts';
import { Button, Chip, ListItem, Sheet, TextField, space, StatusText } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { VoiceRecorder } from '@/features/messaging/VoiceRecorder';
import { citasApi } from './api';
import { uploadPickedPhotos } from '@/shell/PhotoSlots';

type Kind = DatingAnswer['kind'];
const KINDS: Kind[] = ['texto', 'foto', 'voz'];

/** Escribe la respuesta, elige una foto o graba una nota de voz de 30 s como máximo. */
function AnswerInput({
  prompt,
  before,
  text,
  onText,
  onDone,
  onBack,
}: {
  prompt: Prompt;
  /** La respuesta que se está cambiando. */
  before?: DatingAnswer;
  /** Lo escrito vive en la hoja: cambiar de pregunta no lo borra. */
  text: string;
  onText: (text: string) => void;
  onDone: (a: DatingAnswer) => void;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const [kind, setKind] = useState<Kind>(before?.kind ?? 'texto');
  const found = contactDetailIn(text);
  const [recording, setRecording] = useState(false);
  const photo = useAction(async () => {
    await uploadPickedPhotos(1, citasApi.uploadPhoto, (media) =>
      onDone({ prompt, kind: 'foto', text: null, media }),
    );
  });
  const voice = useAction(async (uri: string) => {
    const media = await citasApi.uploadVoice(await (await fetch(uri)).blob());
    onDone({ prompt, kind: 'voz', text: null, media });
  });
  return (
    <View style={{ gap: space[4] }}>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t('citas.answerAs')}
        style={{ flexDirection: 'row', gap: space[2] }}
      >
        {KINDS.map((k) => (
          <Chip
            key={k}
            label={t(`citas.answerKinds.${k}`)}
            selected={kind === k}
            onPress={() => setKind(k)}
          />
        ))}
      </View>
      {kind === 'texto' ? (
        <>
          <TextField
            label={t('citas.answerText')}
            value={text}
            onChangeText={onText}
            maxLength={ANSWER_TEXT_MAX}
            multiline
          />
          <StatusText message={found ? t('citas.noContact', { found }) : null} />
          <Button
            label={t(before ? 'common.save' : 'citas.addAnswerButton')}
            block
            onPress={
              text.trim() && !found
                ? () => onDone({ prompt, kind, text: text.trim(), media: null })
                : undefined
            }
          />
        </>
      ) : null}
      {kind === 'foto' ? (
        <Button
          label={t('citas.choosePhoto')}
          block
          loading={photo.busy}
          onPress={() => void photo.run()}
        />
      ) : null}
      {kind === 'voz' && !recording ? (
        <Button
          label={t('citas.recordVoice')}
          block
          loading={voice.busy}
          onPress={() => setRecording(true)}
        />
      ) : null}
      {kind === 'voz' && recording ? (
        <VoiceRecorder
          maxMs={VOICE_ANSWER_MAX_SECONDS * 1000}
          sendLabel={t('citas.useRecording')}
          onCancel={() => setRecording(false)}
          onSend={(file) => {
            setRecording(false);
            void voice.run(file.uri);
          }}
        />
      ) : null}
      <StatusText message={photo.error} />
      <StatusText message={voice.error} />
      <Button
        label={t('citas.otherPrompt')}
        variant="ghost"
        centered
        disabled={photo.busy || voice.busy}
        onPress={onBack}
      />
    </View>
  );
}

/** Añadir una respuesta al perfil (CIT-01): primero la pregunta, luego texto, foto o voz. */
export function AnswerSheet({
  used,
  editing,
  onAdd,
  onClose,
}: {
  used: Prompt[];
  /** Una respuesta ya puesta, para corregirla. */
  editing?: DatingAnswer;
  onAdd: (answer: DatingAnswer) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [prompt, setPrompt] = useState<Prompt | null>(editing?.prompt ?? null);
  const [text, setText] = useState(editing?.text ?? '');
  const available = PROMPTS.filter((p) => p === editing?.prompt || !used.includes(p));
  return (
    <Sheet
      visible
      title={t(prompt ? `citas.prompts.${prompt}` : 'citas.choosePrompt')}
      onClose={onClose}
    >
      {prompt ? (
        <AnswerInput
          prompt={prompt}
          before={editing?.prompt === prompt ? editing : undefined}
          text={text}
          onText={setText}
          onDone={onAdd}
          onBack={() => setPrompt(null)}
        />
      ) : (
        <View>
          {available.map((p, i) => (
            <ListItem
              key={p}
              title={t(`citas.prompts.${p}`)}
              chevron
              last={i === available.length - 1}
              onPress={() => setPrompt(p)}
            />
          ))}
        </View>
      )}
    </Sheet>
  );
}
