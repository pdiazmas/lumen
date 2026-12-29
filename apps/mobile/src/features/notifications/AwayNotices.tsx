import type { PushLinkCode } from '@lumen/contracts';
import { Button, ListItem, Sheet, StatusText, Text, space } from '@lumen/ui';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState, Linking, View } from 'react-native';
import { API_URL } from '@/api/client';
import { safetyApi } from '@/api/safety';
import { useResource } from '@/api/useResource';
import { CopyButton } from '@/shell/CopyButton';
import { ListSection } from '@/shell/ListSection';

const STEPS = ['step1', 'step2', 'step3'] as const;

/**
 * Avisos con la app cerrada sin la cuenta de desarrollador de Apple (NUC-16, D-287): los recibe una
 * web añadida a la pantalla de inicio, que se une a esta sesión con un código que ya lleva puesto. Si
 * el servidor no los ofrece, no se enseña nada.
 */
export function AwayNotices() {
  const { t } = useTranslation();
  const { data: link, reload } = useResource(safetyApi.pushLink);
  const [offer, setOffer] = useState<PushLinkCode | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // El código se usa fuera de la app: al volver, ya puede estar hecho.
  useEffect(() => {
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void reload();
    });
    return () => listener.remove();
  }, [reload]);

  const attempt = async (action: () => Promise<void>) => {
    setBusy(true);
    setFailed(false);
    await action().catch(() => setFailed(true));
    setBusy(false);
  };
  const turnOn = () => attempt(async () => setOffer(await safetyApi.offerPushLink()));
  const turnOff = () =>
    attempt(async () => {
      await safetyApi.removePushLink();
      await reload();
    });

  if (!link || (!link.available && !link.linked)) return null;
  return (
    <ListSection title={t('safety.away.title')}>
      <ListItem
        title={t('safety.away.row')}
        subtitle={t(link.linked ? 'safety.away.on' : 'safety.away.off')}
        fullText
        trailingControl
        trailing={
          <Button
            label={t(link.linked ? 'safety.away.turnOff' : 'safety.away.turnOn')}
            small
            loading={busy}
            onPress={() => void (link.linked ? turnOff() : turnOn())}
          />
        }
        last
      />
      <StatusText message={failed ? t('safety.away.failed') : null} />
      {offer && !link.linked ? (
        <Sheet visible title={t('safety.away.sheet')} onClose={() => setOffer(null)}>
          <Text tone="inkMuted">{t('safety.away.intro')}</Text>
          <View style={{ gap: space[2] }}>
            {STEPS.map((step, i) => (
              <Text key={step}>{`${i + 1}. ${t(`safety.away.${step}`)}`}</Text>
            ))}
          </View>
          <Button
            label={t('safety.away.open')}
            variant="solid"
            block
            onPress={() =>
              void Linking.openURL(`${API_URL}/avisos/#codigo=${offer.code}`).catch(() =>
                setFailed(true),
              )
            }
          />
          <Text tone="inkMuted">{t('safety.away.code')}</Text>
          <Text
            variant="titleLg"
            selectable
            accessibilityLabel={[...offer.code].join(' ')}
            style={{ textAlign: 'center', letterSpacing: 4 }}
          >
            {offer.code}
          </Text>
          <CopyButton label={t('safety.away.copy')} text={offer.code} />
        </Sheet>
      ) : null}
    </ListSection>
  );
}
