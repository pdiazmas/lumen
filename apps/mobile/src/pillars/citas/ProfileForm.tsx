import {
  ageOn,
  BirthDateSchema,
  contactDetailIn,
  DATING_AGE_MIN,
  DATING_ANSWERS_MAX,
  DATING_CITY_MAX,
  DATING_JOB_MAX,
  DATING_PHOTOS_MAX,
  DATING_PHOTOS_MIN,
  datingAgeRange,
  datingName,
  DatingProfileInputSchema,
  GenderSchema,
  OPENER_MAX,
  type AnswerInput,
  type DatingAnswer,
  type DatingPreferences,
  type DatingStatus,
  type Gender,
  type Intention,
} from '@lumen/contracts';
import {
  useAnnouncement,
  Button,
  Checkbox,
  Chip,
  IconButton,
  ListItem,
  Text,
  TextField,
  space,
  StatusText,
} from '@lumen/ui';
import { useLocalSearchParams } from 'expo-router';
import { useStillHere } from '@/shell/useStillHere';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { ActionError } from '@/api/actionError';
import { ApiError } from '@/api/client';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { clock } from '@/shell/clock';
import { ListSection } from '@/shell/ListSection';
import { goBack } from '@/shell/navigation';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { useStepBack } from '@/shell/useStepBack';
import { useSession } from '@/state/session';
import { AnswerSheet } from './AnswerSheet';
import { BirthDateField } from './BirthDateField';
import { citasApi, citasMediaUrl } from './api';
import { IntentionList } from './IntentionList';
import { PhotoSlots } from '@/shell/PhotoSlots';
import { PreferencesFields } from './PreferencesFields';

const STEPS = 3;
const DAY_S = 24 * 3600;
const GENDER_WAIT = 'citas.genderWait';

/** Una espera de días al guardar es la del género, que se cambia una vez al mes. */
const isGenderWait = (error: unknown) =>
  error instanceof ApiError && error.code === 'RATE_LIMITED' && error.retryAfter > DAY_S;

/** El dato de contacto que hay en un campo, dicho debajo de él. */
function useContactError() {
  const { t } = useTranslation();
  return (text: string) => {
    const found = contactDetailIn(text);
    return found ? t('citas.noContact', { found }) : undefined;
  };
}

interface Draft {
  /** Sin elegir al empezar: proponer una la elegiría por quien va deprisa. */
  intention: Intention | null;
  birthDate: string;
  gender: Gender | null;
  job: string;
  city: string;
  photos: string[];
  answers: DatingAnswer[];
  opener: string;
  preferences: DatingPreferences;
  /** Las preferencias propuestas; si son las mismas, nadie las ha cambiado. */
  suggested: DatingPreferences;
}

const toInput = (answer: DatingAnswer): AnswerInput =>
  answer.kind === 'texto'
    ? { prompt: answer.prompt, kind: 'texto', text: answer.text ?? '' }
    : { prompt: answer.prompt, kind: answer.kind, mediaId: answer.media?.id ?? '' };

/** Lo que falla en una fecha ya escrita entera, o undefined si vale. */
const birthDateProblem = (birthDate: string) => {
  if (birthDate.length < 10) return undefined;
  if (!BirthDateSchema.safeParse(birthDate).success) return 'citas.birthDateWrong';
  return isAdult(birthDate) ? undefined : 'citas.birthDateInvalid';
};

/** Lo primero que falta en el paso 1, en el orden en que se pide. */
const aboutMissing = ({ intention, gender, birthDate }: Draft) => {
  if (!intention) return 'citas.intentionMissing';
  if (!gender) return 'citas.genderMissing';
  return birthDateProblem(birthDate) ?? 'citas.birthDateMissing';
};

/** Lo primero que falta en el paso 2. */
const photosMissing = ({ photos }: Draft) =>
  photos.length < DATING_PHOTOS_MIN ? 'citas.photosMissing' : 'citas.answerMissing';

const isAdult = (birthDate: string) =>
  BirthDateSchema.safeParse(birthDate).success && ageOn(birthDate, new Date()) >= DATING_AGE_MIN;

/** Paso 1: qué buscas, género, fecha de nacimiento, trabajo y ciudad. */
function AboutStep({
  draft,
  creating,
  recreating,
  set,
}: {
  draft: Draft;
  /** La fecha de nacimiento se escribe al crear el perfil y después ya no se cambia. */
  creating: boolean;
  /** Se acaba de borrar un perfil: la fecha y el género son los de aquel. */
  recreating: boolean;
  set: (change: Partial<Draft>) => void;
}) {
  const { t } = useTranslation();
  const date = useFormatDate({ day: 'numeric', month: 'long', year: 'numeric' });
  const problem = birthDateProblem(draft.birthDate);
  const account = useSession((s) => s.account);
  const name = datingName(account?.displayName ?? null);
  const contactError = useContactError();
  return (
    <View style={{ gap: space[6] }}>
      {account ? (
        <Text tone="inkMuted">{name ? t('citas.nameShown', { name }) : t('citas.nameHidden')}</Text>
      ) : null}
      <IntentionList value={draft.intention} onChange={(intention) => set({ intention })} />
      <ListSection radiogroup title={t('citas.gender')}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          {(recreating && draft.gender ? [draft.gender] : GenderSchema.options).map((gender) => (
            <Chip
              key={gender}
              label={t(`citas.genders.${gender}`)}
              selected={draft.gender === gender}
              onPress={recreating ? undefined : () => set({ gender })}
            />
          ))}
        </View>
        {creating ? null : (
          <Text variant="bodySm" tone="inkMuted">
            {t('citas.genderOnce')}
          </Text>
        )}
      </ListSection>
      {creating && !recreating ? (
        <BirthDateField
          value={draft.birthDate}
          error={problem && t(problem)}
          onChange={(birthDate) => set({ birthDate })}
        />
      ) : (
        <ListItem
          title={`${t('citas.birthDate')}: ${date(`${draft.birthDate}T12:00:00`)}`}
          subtitle={t(recreating ? 'citas.formerFixed' : 'citas.birthDateFixed')}
          last
        />
      )}
      <TextField
        label={t('citas.job')}
        value={draft.job}
        error={contactError(draft.job)}
        onChangeText={(job) => set({ job })}
        maxLength={DATING_JOB_MAX}
      />
      <TextField
        label={t('citas.city')}
        value={draft.city}
        error={contactError(draft.city)}
        onChangeText={(city) => set({ city })}
        maxLength={DATING_CITY_MAX}
      />
    </View>
  );
}

/** Paso 2 (m-cit-crear-perfil): fotos, respuestas en texto, foto o voz y la pregunta para empezar (CIT-11). */
function PhotosStep({ draft, set }: { draft: Draft; set: (change: Partial<Draft>) => void }) {
  const { t } = useTranslation();
  /** Lo que se escribe en la hoja: una respuesta nueva o el cambio de una puesta. */
  const contactError = useContactError();
  const [answering, setAnswering] = useState<'nueva' | DatingAnswer | null>(null);
  const editing = answering === 'nueva' ? undefined : (answering ?? undefined);
  const detail = (answer: DatingAnswer) => {
    if (answer.kind === 'texto') return answer.text ?? undefined;
    if (answer.kind === 'foto') return t('citas.photoAnswer');
    return `${t('citas.voiceAnswer')} · ${clock(answer.media?.durationMs ?? 0)}`;
  };
  return (
    <View style={{ gap: space[6] }}>
      <View style={{ gap: space[2] }}>
        <Text variant="bodySm" tone="inkMuted">
          {t('citas.photosHint')}
        </Text>
        <PhotoSlots
          photos={draft.photos}
          min={DATING_PHOTOS_MIN}
          max={DATING_PHOTOS_MAX}
          url={citasMediaUrl}
          upload={citasApi.uploadPhoto}
          onChange={(photos) => set({ photos })}
        />
      </View>
      <ListSection title={t('citas.answers')}>
        {draft.answers.map((answer) => (
          <ListItem
            key={answer.prompt}
            title={t(`citas.prompts.${answer.prompt}`)}
            subtitle={detail(answer)}
            onPress={() => setAnswering(answer)}
            trailingControl
            trailing={
              <IconButton
                icon="papelera"
                label={t('citas.removeAnswer', {
                  prompt: t(`citas.prompts.${answer.prompt}`),
                })}
                onPress={() =>
                  set({ answers: draft.answers.filter((a) => a.prompt !== answer.prompt) })
                }
              />
            }
          />
        ))}
        {draft.answers.length < DATING_ANSWERS_MAX ? (
          <ListItem
            icon="anadir"
            title={t(draft.answers.length ? 'citas.addAnswer' : 'citas.addFirstAnswer')}
            last
            onPress={() => setAnswering('nueva')}
          />
        ) : null}
      </ListSection>
      <TextField
        label={t('citas.opener')}
        help={t('citas.openerHelp')}
        placeholder={t('citas.openerExample')}
        value={draft.opener}
        error={contactError(draft.opener)}
        onChangeText={(opener) => set({ opener })}
        maxLength={OPENER_MAX}
        multiline
      />
      {answering ? (
        <AnswerSheet
          used={draft.answers.map((a) => a.prompt)}
          editing={editing}
          onClose={() => setAnswering(null)}
          onAdd={(answer) => {
            set({
              answers: editing
                ? draft.answers.map((a) => (a.prompt === editing.prompt ? answer : a))
                : [...draft.answers, answer],
            });
            setAnswering(null);
          }}
        />
      ) : null}
    </View>
  );
}

function Form({ status, initialStep }: { status: DatingStatus; initialStep: number }) {
  const { t } = useTranslation();
  const profile = status.profile;
  const [step, setStep] = useState(status.profile ? initialStep : 1);
  const [draft, setDraft] = useState<Draft>({
    intention: profile?.intention ?? null,
    birthDate: profile?.birthDate ?? status.former?.birthDate ?? '',
    gender: profile?.gender ?? status.former?.gender ?? null,
    job: profile?.job ?? '',
    city: profile?.city ?? '',
    photos: profile?.photos ?? [],
    answers: profile?.answers ?? [],
    opener: profile?.opener ?? '',
    preferences: status.preferences,
    suggested: status.preferences,
  });
  const creating = profile === null;
  const [consent, setConsent] = useState(false);
  const set = (change: Partial<Draft>) =>
    setDraft((d) => {
      const next = { ...d, ...change };
      // Al escribir la fecha se proponen las edades cercanas a la propia, si no se han tocado.
      const suggest =
        creating && change.birthDate && isAdult(change.birthDate) && d.preferences === d.suggested;
      if (!suggest) return next;
      const suggested = {
        ...d.preferences,
        ...datingAgeRange(ageOn(next.birthDate, new Date())),
      };
      return { ...next, preferences: suggested, suggested };
    });
  const hasContact = {
    about: [draft.job, draft.city].some(contactDetailIn),
    photos: [draft.opener, ...draft.answers.map((a) => a.text ?? '')].some(contactDetailIn),
  };
  const parsed = DatingProfileInputSchema.safeParse({
    birthDate: draft.birthDate,
    gender: draft.gender,
    intention: draft.intention,
    job: draft.job,
    city: draft.city,
    photoIds: draft.photos,
    answers: draft.answers.map(toInput),
    opener: draft.opener.trim() || null,
  });
  const { preferences } = draft;
  const savable = parsed.success && preferences.interestedIn.length > 0;
  const ready = [
    isAdult(draft.birthDate) &&
      draft.gender !== null &&
      draft.intention !== null &&
      !hasContact.about,
    parsed.success,
    savable && (consent || !creating),
  ][step - 1];
  const previous = () => setStep(step - 1);
  const leave = useStepBack(step > 1, previous);
  const stillHere = useStillHere();
  const save = useAction(async () => {
    if (!parsed.success) return;
    // Todo en la misma petición: un corte entre dos dejaría el perfil a la vista de quien no se quiere.
    const input = { ...parsed.data, preferences };
    await citasApi.save(creating ? { ...input, sensitiveConsent: true } : input).catch((error) => {
      // Con el género de antes se puede guardar lo demás.
      if (profile && isGenderWait(error)) {
        set({ gender: profile.gender });
        throw new ActionError(GENDER_WAIT);
      }
      throw error;
    });
    leave();
    if (stillHere()) goBack('/citas');
  });
  // De los demás fallos basta con saber que no se ha guardado.
  const explained = save.errorCode === 'VALIDATION_FAILED' || save.error === t(GENDER_WAIT);
  const last = step === STEPS;
  const progress = t('citas.step', { current: step, total: STEPS });
  useAnnouncement(step > 1 ? progress : null, true);
  const missing = ready
    ? null
    : (step === 1 ? hasContact.about : hasContact.photos)
      ? t('citas.contactMissing')
      : step === 1
        ? t(aboutMissing(draft))
        : step === 2
          ? t(photosMissing(draft), { photos: DATING_PHOTOS_MIN })
          : t(
              preferences.interestedIn.length ? 'citas.consentMissing' : 'citas.preferencesMissing',
            );
  return (
    <Screen
      resetKey={String(step)}
      header={
        <ScreenHeader
          title={t('citas.profileTitle')}
          leading={
            <IconButton
              icon="atras"
              label={t('common.back')}
              onPress={() => (step > 1 ? previous() : goBack('/citas'))}
            />
          }
          actions={
            // Comparte línea con el título: si crece más, no le deja sitio.
            <Text variant="bodySm" tone="inkMuted" maxFontSizeMultiplier={1.3}>
              {progress}
            </Text>
          }
        />
      }
      footer={
        <View style={{ gap: space[2] }}>
          <StatusText message={save.error && !explained ? t('common.saveFailed') : save.error} />
          {missing ? (
            // Con la letra muy grande, el pie taparía lo que pide rellenar.
            <Text variant="bodySm" tone="inkMuted" maxFontSizeMultiplier={1.4}>
              {missing}
            </Text>
          ) : null}
          <Button
            label={last ? t('common.save') : t('common.continue')}
            block
            loading={save.busy}
            onPress={
              ready && !save.busy ? () => (last ? void save.run() : setStep(step + 1)) : undefined
            }
          />
          {/* Para cambiar una sola cosa no hace falta pasar por los tres pasos. */}
          {creating || last ? null : (
            <Button
              label={t('common.save')}
              variant="secondary"
              block
              disabled={save.busy}
              onPress={savable ? () => void save.run() : undefined}
            />
          )}
        </View>
      }
    >
      {step === 1 ? (
        <AboutStep
          draft={draft}
          creating={creating}
          recreating={creating && !!status.former}
          set={set}
        />
      ) : null}
      {step === 2 ? <PhotosStep draft={draft} set={set} /> : null}
      {step === 3 ? (
        <PreferencesFields
          value={preferences}
          located={!!status.located}
          onChange={(preferences) => set({ preferences })}
        />
      ) : null}
      {step === 3 && creating ? (
        <Checkbox label={t('citas.sensitiveConsent')} value={consent} onChange={setConsent} />
      ) : null}
    </Screen>
  );
}

/** Crear o editar el perfil de Citas en tres pasos (m-cit-crear-perfil, CIT-01, CIT-02, CIT-34). */
export default function ProfileForm() {
  const { t } = useTranslation();
  const { paso } = useLocalSearchParams<{ paso?: string }>();
  const { data, failed, reload } = useResource(citasApi.status);
  if (data) return <Form status={data} initialStep={paso === '2' ? 2 : 1} />;
  return (
    <Screen
      onRefresh={reload}
      failed={failed}
      loading={!failed}
      header={<ScreenHeader title={t('citas.profileTitle')} leading={<BackButton />} />}
    >
      {null}
    </Screen>
  );
}
