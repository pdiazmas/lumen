import {
  AudienceSettingSchema,
  HIDDEN_WORD_MAX,
  HIDDEN_WORDS_MAX,
  OLD_FOLLOWER_DAYS,
  SensitiveLevelSchema,
  type SafetyOverview,
  type SafetySettings,
} from '@lumen/contracts';
import { Button, ListItem, Sheet, Switch, Text, TextField, space, StatusText } from '@lumen/ui';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { controlsApi, postsApi } from './api';
import { useFocusedResource } from '@/api/useFocusedResource';
import { SectionTitle } from '@/shell/ListSection';

type Choice = 'comments' | 'tags' | 'reposts' | 'sensitive';

const OPTIONS: Record<Choice, readonly string[]> = {
  comments: AudienceSettingSchema.options,
  tags: AudienceSettingSchema.options,
  reposts: AudienceSettingSchema.options,
  sensitive: SensitiveLevelSchema.options,
};
const labelKey = (choice: Choice, value: string) =>
  choice === 'sensitive' ? `social.sensitiveLevel.${value}` : `social.audience.${value}`;

/** Elegir una opción: quién puede comentar, etiquetar o repostear, o el contenido sensible. */
function ChoiceSheet({
  choice,
  value,
  onPick,
  onClose,
}: {
  choice: Choice;
  value: string;
  onPick: (value: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const options = OPTIONS[choice];
  return (
    <Sheet visible title={t(`social.safetyChoice.${choice}`)} onClose={onClose}>
      <View>
        {options.map((option, i) => (
          <ListItem
            key={option}
            title={t(labelKey(choice, option))}
            selected={option === value}
            last={i === options.length - 1}
            onPress={() => onPick(option)}
          />
        ))}
      </View>
      {choice === 'sensitive' ? (
        <Text variant="bodySm" tone="inkMuted">
          {t('social.sensitiveText')}
        </Text>
      ) : null}
    </Sheet>
  );
}

/** Palabras ocultas: una por línea o separadas por comas (SOC-24). */
function HiddenWordsSheet({
  words,
  onSave,
  onClose,
}: {
  words: string[];
  onSave: (words: string[]) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState(words.join(', '));
  const parsed = text
    .split(/[,\n]/)
    .map((w) => w.trim())
    .filter(Boolean);
  const save = useAction(async () => {
    await onSave(parsed);
    onClose();
  });
  const tooLong = parsed.some((w) => w.length > HIDDEN_WORD_MAX);
  const tooMany = parsed.length > HIDDEN_WORDS_MAX;
  return (
    <Sheet visible title={t('social.hiddenWords')} onClose={onClose}>
      <View style={{ gap: space[3] }}>
        <TextField
          label={t('social.hiddenWordsField')}
          help={t('social.hiddenWordsHelp')}
          error={
            tooLong
              ? t('social.hiddenWordTooLong', { count: HIDDEN_WORD_MAX })
              : tooMany
                ? t('social.hiddenWordsTooMany', { count: HIDDEN_WORDS_MAX })
                : undefined
          }
          value={text}
          onChangeText={setText}
          autoCapitalize="none"
          multiline
        />
        <StatusText message={save.error ? t('social.saveFailed') : null} />
        <Button
          label={t('social.save')}
          block
          loading={save.busy}
          disabled={tooLong || tooMany}
          onPress={() => void save.run()}
        />
      </View>
    </Sheet>
  );
}

function Controls({ initial }: { initial: SafetyOverview }) {
  const { t } = useTranslation();
  const [overview, setOverview] = useState(initial);
  useEffect(() => setOverview(initial), [initial]);
  const { settings } = overview;
  const [choice, setChoice] = useState<Choice | null>(null);
  const [words, setWords] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  // En fila: cambiar otro ajuste mientras se guarda el anterior no pierde ninguno.
  const saving = useRef(Promise.resolve());
  const save = (send: () => Promise<SafetyOverview>) => {
    setSaveFailed(false);
    saving.current = saving.current.then(send).then(setOverview, () => setSaveFailed(true));
  };
  const update = (change: Partial<SafetySettings>) => save(() => controlsApi.update(change));
  const row = (key: Choice, last?: boolean) => (
    <ListItem
      title={t(`social.safetyChoice.${key}`)}
      trailing={
        <Text variant="bodySm" tone="inkMuted">
          {t(labelKey(key, settings[key]))}
        </Text>
      }
      chevron
      last={last}
      onPress={() => setChoice(key)}
    />
  );
  return (
    <>
      <SectionTitle>{t('social.interactions')}</SectionTitle>
      <View>
        <ListItem
          icon="ocultar"
          title={t('social.hiddenWords')}
          subtitle={t('social.hiddenWordsCount', { count: settings.hiddenWords.length })}
          chevron
          onPress={() => setWords(true)}
        />
        <ListItem
          icon="candado"
          title={t('social.restricted')}
          subtitle={t('social.restrictedText')}
          trailing={
            <Text variant="bodySm" tone="inkMuted">
              {String(overview.restricted)}
            </Text>
          }
          chevron
          onPress={() => router.push('/social/restringidos')}
        />
        <ListItem
          icon="silencio"
          title={t('social.muted')}
          subtitle={t('social.mutedText')}
          chevron
          onPress={() => router.push('/social/silenciados')}
        />
        <ListItem
          icon="block"
          title={t('social.blocked')}
          subtitle={t('social.blockedText')}
          chevron
          onPress={() => router.push('/privacidad/bloqueados')}
        />
        <Switch
          label={t('social.limitInteractions')}
          description={t('social.limitText', { count: OLD_FOLLOWER_DAYS })}
          value={!!overview.limitUntil}
          onChange={(on) => save(() => controlsApi.limit(on ? OLD_FOLLOWER_DAYS : null))}
          last
        />
      </View>
      <SectionTitle>{t('social.whoCan')}</SectionTitle>
      <View>
        {row('comments')}
        {row('tags')}
        {row('reposts', true)}
      </View>
      <SectionTitle>{t('social.content')}</SectionTitle>
      <View>
        {row('sensitive')}
        <Switch
          label={t('social.hideLikeCounts')}
          value={settings.hideLikeCounts}
          onChange={(hideLikeCounts) => update({ hideLikeCounts })}
          last
        />
      </View>
      <StatusText message={saveFailed ? t('social.saveFailed') : null} />
      {choice ? (
        <ChoiceSheet
          choice={choice}
          value={settings[choice]}
          onClose={() => setChoice(null)}
          onPick={(value) => {
            setChoice(null);
            update({ [choice]: value });
          }}
        />
      ) : null}
      {words ? (
        <HiddenWordsSheet
          words={settings.hiddenWords}
          onClose={() => setWords(false)}
          onSave={async (hiddenWords) => {
            setOverview(await controlsApi.update({ hiddenWords }));
          }}
        />
      ) : null}
    </>
  );
}

/** «Para ti» aprende de lo que se mira; aquí se le puede pedir que lo olvide y empiece de nuevo. */
function Recommendations() {
  const { t } = useTranslation();
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <SectionTitle>{t('social.recommendations')}</SectionTitle>
      <ListItem
        icon="girar"
        title={t('social.resetRecommendations')}
        subtitle={t('social.recommendationsText')}
        chevron
        last
        onPress={() => setConfirming(true)}
      />
      {confirming ? (
        <ConfirmSheet
          title={t('social.resetRecommendations')}
          text={t('social.resetRecommendationsText')}
          onConfirm={async () => {
            await postsApi.resetViews();
            setConfirming(false);
          }}
          onClose={() => setConfirming(false)}
        />
      ) : null}
    </>
  );
}

/** Controles de seguridad (m-soc-seguridad, SOC-24, SOC-36). */
export default function SafetyControls() {
  const { t } = useTranslation();
  const { data, failed, reload } = useFocusedResource(controlsApi.overview);
  return (
    <Screen
      loading={!data && !failed}
      failed={failed && !data}
      onRefresh={reload}
      header={<ScreenHeader title={t('social.safetyTitle')} leading={<BackButton />} />}
    >
      {data ? (
        <>
          <Controls initial={data} />
          <Recommendations />
        </>
      ) : null}
    </Screen>
  );
}
