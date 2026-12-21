import type { ModerationReason } from '@lumen/contracts';
import { Button, Checkbox, Text } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { BackButton } from '@/shell/BackButton';
import { ReportReasons } from '@/shell/ReportReasons';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { moderationApi } from './api';

/** Motivos que ve la persona, en el orden del diseño (m-trv-denunciar). */
const REASONS = [
  'acoso',
  'suplantacion',
  'fraude',
  'sexual',
  'odio',
  'menor',
  'otro',
] as const satisfies readonly ModerationReason[];

/** Denunciar una cuenta en todo LUMEN y, si se quiere, bloquearla (TRV-07). */
export default function Report() {
  const { t } = useTranslation();
  const accountId = useLocalSearchParams<{ cuenta?: string }>().cuenta ?? '';
  const [reason, setReason] = useState<ModerationReason | null>(null);
  const [block, setBlock] = useState(false);
  const [sent, setSent] = useState(false);
  const send = useAction(async (chosen: ModerationReason) => {
    await moderationApi.report({ accountId, reason: chosen, block });
    setSent(true);
  });
  const footer = sent ? (
    <Button label={t('moderation.done')} variant="solid" block onPress={() => router.back()} />
  ) : (
    <Button
      label={t('common.continue')}
      variant="solid"
      block
      loading={send.busy}
      onPress={reason ? () => void send.run(reason) : undefined}
    />
  );
  return (
    <Screen
      header={<ScreenHeader title={t('moderation.reportTitle')} leading={<BackButton />} />}
      footer={footer}
    >
      {sent ? (
        <Text accessibilityLiveRegion="polite">{t('moderation.sent')}</Text>
      ) : (
        <>
          <Text tone="inkMuted">{t('moderation.reportIntro')}</Text>
          <ReportReasons
            value={reason}
            onChange={setReason}
            reasons={REASONS}
            title={t('moderation.what')}
            label={(r) => t(`moderation.reason.${r}`)}
          />
          <Checkbox label={t('moderation.alsoBlock')} value={block} onChange={setBlock} />
          {send.error ? <Text tone="danger">{send.error}</Text> : null}
        </>
      )}
    </Screen>
  );
}
