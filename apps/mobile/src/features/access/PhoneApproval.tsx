import type { ApprovalClaim, ApprovalStart } from '@lumen/contracts';
import { Button, StatusText, Text, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useAnswer } from './useAnswer';

interface Props {
  ask: () => Promise<ApprovalStart>;
  onApproved: (approved: Extract<ApprovalClaim, { status: 'approved' }>) => Promise<unknown> | void;
}

function Ask({ ask, onApproved }: Props) {
  const { t } = useTranslation();
  const [asked, setAsked] = useState<ApprovalStart | null>(null);
  const { run, busy, error } = useAction(async () => setAsked(await ask()), {
    CONFLICT: 'approve.noPhone',
    CHALLENGE_EXPIRED: 'auth.signInExpired',
  });
  const answer = useAnswer(asked?.requestId, onApproved);
  if (asked && answer === 'waiting')
    return (
      <View style={{ gap: space[2] }} accessibilityLiveRegion="polite">
        <Text>{t('approve.typeNumber')}</Text>
        <Text variant="titleLg" align="center" selectable>
          {String(asked.number)}
        </Text>
        <Text variant="bodySm" tone="inkMuted">
          {t('approve.where')}
        </Text>
      </View>
    );
  return (
    <View style={{ gap: space[2] }}>
      <Button
        label={t('approve.fromPhone')}
        icon="movil"
        variant="secondary"
        block
        loading={busy}
        onPress={() => void run()}
      />
      <StatusText message={error ?? (asked ? t(`approve.${answer}`) : null)} />
    </View>
  );
}

/**
 * Aprobar algo desde el móvil en vez de con un código o una contraseña, que siguen estando al lado
 * (D-290). Solo en el navegador: en el móvil sería pedírselo a sí mismo.
 */
export const PhoneApproval = (props: Props) => (Platform.OS === 'web' ? <Ask {...props} /> : null);
