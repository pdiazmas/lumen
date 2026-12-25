import { EXPORT_SECTION_PILLAR, EXPORT_SECTIONS, type ExportSection } from '@lumen/contracts';
import { Button, Checkbox, StatusText, Text } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { privacyApi } from '@/api/privacy';
import { exportMessages } from '@/features/privacy/exportMessages';
import { saveExport } from '@/features/privacy/saveExport';
import { useMessaging } from '@/messaging/state';
import { compiledPillars } from '@/pillars/registry';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useConfirmedAction } from '@/shell/useConfirmedAction';

/** Solo se ofrecen las partes de los pilares que trae esta versión de la app. */
const available = (): ExportSection[] => {
  const pillars: string[] = compiledPillars();
  return EXPORT_SECTIONS.filter((s) => {
    const pillar = EXPORT_SECTION_PILLAR[s];
    return pillar === null || pillars.includes(pillar);
  });
};

/** Descargar mis datos (m-nuc-descargar-datos, NUC-17). */
export default function DescargarDatos() {
  const { t } = useTranslation();
  const [sections] = useState(available);
  const [selected, setSelected] = useState<ExportSection[]>(sections);
  const [ready, setReady] = useState(false);
  // Los chats solo están en el móvil (cifrado de extremo a extremo): se añaden desde aquí.
  const runtime = useMessaging((s) => s.runtime);
  const [withMessages, setWithMessages] = useState(true);
  const toggle = (section: ExportSection, on: boolean) =>
    setSelected((s) => (on ? [...s, section] : s.filter((x) => x !== section)));
  const { run, busy, error, sheet } = useConfirmedAction(async () => {
    setReady(false);
    const data = selected.length ? await privacyApi.exportData({ sections: selected }) : null;
    const messages = runtime && withMessages ? await exportMessages(runtime) : undefined;
    await saveExport({
      generatedAt: data?.generatedAt ?? new Date().toISOString(),
      sections: data?.sections ?? {},
      messages,
    });
    setReady(true);
  });

  return (
    <Screen
      header={<ScreenHeader title={t('privacy.download')} leading={<BackButton />} />}
      footer={
        <Button
          label={t('privacy.downloadButton')}
          block
          disabled={selected.length === 0 && !(runtime && withMessages)}
          loading={busy}
          onPress={() => void run()}
        />
      }
    >
      <Text tone="inkMuted">{t('privacy.downloadIntro')}</Text>
      <View>
        {sections.map((section) => (
          <Checkbox
            key={section}
            label={t(`privacy.section.${section}`)}
            value={selected.includes(section)}
            onChange={(on) => toggle(section, on)}
          />
        ))}
        {runtime ? (
          <Checkbox
            label={t('privacy.messagesSection')}
            value={withMessages}
            onChange={setWithMessages}
          />
        ) : null}
      </View>
      {runtime ? (
        <Text variant="bodySm" tone="inkMuted">
          {t('privacy.messagesSectionHelp')}
        </Text>
      ) : null}
      <StatusText
        variant="bodySm"
        tone={error ? 'danger' : 'inkMuted'}
        message={error ?? (ready ? t('privacy.downloadReady') : null)}
      />
      {sheet}
    </Screen>
  );
}
