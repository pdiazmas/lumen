import { DISPOSABLE_CARDS_MAX, type Card, type CardCreate } from '@lumen/contracts';
import { Button, ListItem, StatusText } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { AccountGate } from './AccountGate';
import { bancoApi } from './api';
import { CardFace } from './CardFace';

const openCard = (card: Card) =>
  router.push({ pathname: '/banco/tarjeta/[id]', params: { id: card.id } });

/** Tarjetas (m-ban-tarjetas, BAN-03 a BAN-05): las que hay y las que se pueden crear. */
export default function Cards() {
  const { t } = useTranslation();
  const { data, failed, missing, reload } = useFocusedResource(bancoApi.cards);
  const create = useAction(async (kind: CardCreate['kind']) => {
    try {
      openCard(await bancoApi.createCard({ kind }));
    } finally {
      // También si falla: tras un corte puede haberse creado, y así se ve.
      await reload();
    }
  });
  const cards = data?.cards ?? [];
  const has = (kind: Card['kind']) => cards.some((card) => card.kind === kind);
  const disposables = cards.filter((card) => card.kind === 'desechable').length;
  if (missing) return <AccountGate onOpened={() => void reload()} />;
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
      header={<ScreenHeader title={t('banco.cards')} leading={<BackButton />} />}
      footer={
        data && !has('fisica') ? (
          <Button
            label={t('banco.orderPhysical')}
            variant="secondary"
            icon="anadir"
            block
            onPress={() => router.push('/banco/tarjeta-fisica')}
          />
        ) : undefined
      }
    >
      {cards[0] ? <CardFace card={cards[0]} /> : null}
      {data ? (
        <View>
          {cards.map((card) => (
            <ListItem
              key={card.id}
              icon="tarjeta"
              title={t('banco.cardRow', {
                kind: t(`banco.cardKind.${card.kind}`),
                last4: card.last4,
              })}
              subtitle={t(`banco.cardStatus.${card.status}`)}
              accessibilityLabel={`${t(`banco.cardKind.${card.kind}`)}. ${t('banco.cardEnding', { last: card.last4 })}. ${t(`banco.cardStatus.${card.status}`)}`}
              chevron
              onPress={() => openCard(card)}
            />
          ))}
          {has('virtual') ? null : (
            <ListItem
              icon="tarjeta"
              title={t('banco.createVirtual')}
              subtitle={t('banco.createVirtualText')}
              trailing={
                <Button
                  label={t('banco.create')}
                  accessibilityLabel={`${t('banco.create')}: ${t('banco.createVirtual')}`}
                  small
                  loading={create.busy}
                  onPress={() => void create.run('virtual')}
                />
              }
            />
          )}
          {disposables < DISPOSABLE_CARDS_MAX ? (
            <ListItem
              icon="calendario"
              title={t('banco.createDisposable')}
              subtitle={t('banco.createDisposableText')}
              last
              trailing={
                <Button
                  label={t('banco.create')}
                  accessibilityLabel={`${t('banco.create')}: ${t('banco.createDisposable')}`}
                  small
                  loading={create.busy}
                  variant="secondary"
                  onPress={() => void create.run('desechable')}
                />
              }
            />
          ) : null}
        </View>
      ) : null}
      {data ? (
        <ListItem
          icon="escudo-alerta"
          title={t('banco.blockedMerchants')}
          chevron
          last
          onPress={() => router.push('/banco/comercios')}
        />
      ) : null}
      <StatusText message={create.error} />
    </Screen>
  );
}
