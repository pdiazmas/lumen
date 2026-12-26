import { announce, Button, Sheet, StatusText, Text, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { safetyApi } from '@/api/safety';
import { useAction } from '@/api/useAction';

/**
 * Quien ha pagado engañado (R9B-06): el pago no vuelve solo, y se dice; lo útil en la primera hora es
 * contarlo a soporte con la referencia, bloquear a esa persona y parar la cuenta si alguien más entra.
 */
export function ScamSheet({
  reference,
  person,
  onClose,
}: {
  reference: string;
  /** Con un pago a otra persona de LUMEN; una transferencia va a un IBAN. */
  person?: { accountId: string; name: string };
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [blocked, setBlocked] = useState(false);
  const block = useAction(async (accountId: string) => {
    await safetyApi.block(accountId);
    announce(t('banco.scam.blocked'));
    setBlocked(true);
  });
  const go = (href: Parameters<typeof router.push>[0]) => {
    onClose();
    router.push(href);
  };
  return (
    <Sheet visible title={t('banco.scam.title')} onClose={onClose}>
      <View style={{ gap: space[3] }}>
        <Text>{t('banco.scam.text')}</Text>
        <Button
          label={t('banco.scam.support')}
          block
          onPress={() =>
            go({
              pathname: '/ayuda/nuevo',
              params: {
                tema: 'banco',
                asunto: t('banco.scam.subject', { reference }),
              },
            })
          }
        />
        {person ? (
          <Button
            label={blocked ? t('banco.scam.blocked') : t('banco.scam.block', { name: person.name })}
            variant="secondary"
            block
            loading={block.busy}
            onPress={blocked ? undefined : () => void block.run(person.accountId)}
          />
        ) : null}
        <StatusText message={block.error} />
        <Text tone="inkMuted">{t('banco.scam.freezeText')}</Text>
        <Button
          label={t('banco.scam.freeze')}
          variant="ghost"
          block
          onPress={() => go('/seguridad/emergencia')}
        />
      </View>
    </Sheet>
  );
}
