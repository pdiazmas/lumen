import type { OrderClaim } from '@lumen/contracts';
import { Button, ListItem, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useEuros } from '@/purchases/useEuros';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { useFormatDate } from '@/shell/useFormatDate';
import { comidaApi } from './api';

type Answer = { claim: OrderClaim; refund: boolean };

/**
 * Pedidos que el cliente dice que no llegaron (SEG-28). El restaurante devuelve el pedido o dice
 * que sí lo entregó; entonces decide soporte, igual que si no contesta en un día.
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
  const time = useFormatDate({ dateStyle: 'short', timeStyle: 'short' });
  const [answering, setAnswering] = useState<Answer | null>(null);
  const answer = async ({ claim, refund }: Answer) => {
    await comidaApi.answerClaim(claim.orderId, refund);
    setAnswering(null);
    await onChanged();
  };
  if (!claims.length) return null;
  return (
    <ListSection title={t('comida.claims.title')}>
      {claims.map((claim, i) => {
        const items = claim.items.map((item) => `${item.quantity} × ${item.name}`).join(', ');
        return (
          <ListItem
            key={claim.orderId}
            title={items}
            subtitle={[euros(claim.totalCents), time(claim.createdAt), claim.text]
              .filter(Boolean)
              .join(' · ')}
            trailing={
              <View style={{ gap: space[2] }}>
                <Button
                  label={t('comida.claims.refund')}
                  accessibilityLabel={t('comida.claims.refundLabel', { items })}
                  variant="secondary"
                  small
                  onPress={() => setAnswering({ claim, refund: true })}
                />
                <Button
                  label={t('comida.claims.delivered')}
                  accessibilityLabel={t('comida.claims.deliveredLabel', { items })}
                  variant="ghost"
                  small
                  onPress={() => setAnswering({ claim, refund: false })}
                />
              </View>
            }
            last={i === claims.length - 1}
          />
        );
      })}
      {answering ? (
        <ConfirmSheet
          title={t(answering.refund ? 'comida.claims.refundTitle' : 'comida.claims.deliveredTitle')}
          text={
            answering.refund
              ? t('comida.claims.refundText', { amount: euros(answering.claim.totalCents) })
              : t('comida.claims.deliveredText')
          }
          onConfirm={() => answer(answering)}
          onClose={() => setAnswering(null)}
        />
      ) : null}
    </ListSection>
  );
}
