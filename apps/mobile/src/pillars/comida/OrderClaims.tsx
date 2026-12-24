import { CLAIM_REVIEW_HOURS, type OrderClaim } from '@lumen/contracts';
import { Badge, Button, Card, Text, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useEuros } from '@/purchases/useEuros';
import { CardHeading } from '@/shell/CardHeading';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { useFormatDate } from '@/shell/useFormatDate';
import { comidaApi } from './api';
import { shortCode } from './texts';

type Answer = { claim: OrderClaim; refund: boolean };

const HOUR_MS = 3_600_000;

/** Hasta cuándo puede contestar el restaurante antes de que decida soporte. */
const deadline = (claim: OrderClaim) =>
  new Date(Date.parse(claim.createdAt) + CLAIM_REVIEW_HOURS * HOUR_MS).toISOString();

/**
 * Incidencias por contestar (SEG-28). El restaurante devuelve lo reclamado o dice que no está de
 * acuerdo; entonces decide soporte, igual que si no contesta en el plazo.
 */
export function OrderClaims({
  claims,
  onChanged,
}: {
  claims: OrderClaim[];
  onChanged: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const time = useFormatDate({ dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23' });
  const [answering, setAnswering] = useState<Answer | null>(null);
  const answer = async ({ claim, refund }: Answer) => {
    await comidaApi.answerClaim(claim.orderId, refund);
    setAnswering(null);
    await onChanged();
  };
  if (!claims.length) return null;
  return (
    <ListSection title={t('comida.claims.title')}>
      <View style={{ gap: space[3] }}>
        {claims.map((claim) => {
          const code = shortCode(claim.orderId);
          return (
            <Card key={claim.orderId}>
              <CardHeading
                title={t('comida.orderCode', { code })}
                subtitle={time(claim.createdAt)}
                trailing={<Badge label={t(`comida.issue.reason.${claim.reason}`)} tone="warning" />}
              />
              <Text>{claim.items.map((item) => `${item.quantity} × ${item.name}`).join(', ')}</Text>
              {claim.text ? <Text tone="inkMuted">{`«${claim.text}»`}</Text> : null}
              <Text variant="bodySm" tone="inkMuted">
                {t('comida.claims.amount', {
                  refund: euros(claim.refundCents),
                  total: euros(claim.totalCents),
                })}
              </Text>
              <Text variant="bodySm" tone="inkMuted">
                {t('comida.claims.deadline', { time: time(deadline(claim)) })}
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
                <Button
                  label={t('comida.claims.refund')}
                  accessibilityLabel={t('comida.claims.refundLabel', { code })}
                  variant="secondary"
                  small
                  onPress={() => setAnswering({ claim, refund: true })}
                />
                <Button
                  label={t('comida.claims.disagree')}
                  accessibilityLabel={t('comida.claims.disagreeLabel', { code })}
                  variant="ghost"
                  small
                  onPress={() => setAnswering({ claim, refund: false })}
                />
              </View>
            </Card>
          );
        })}
      </View>
      {answering ? (
        <ConfirmSheet
          title={t(answering.refund ? 'comida.claims.refundTitle' : 'comida.claims.disagreeTitle')}
          text={
            answering.refund
              ? t('comida.claims.refundText', { amount: euros(answering.claim.refundCents) })
              : t('comida.claims.disagreeText')
          }
          onConfirm={() => answer(answering)}
          onClose={() => setAnswering(null)}
        />
      ) : null}
    </ListSection>
  );
}
