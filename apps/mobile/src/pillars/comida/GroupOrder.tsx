import { Badge, Button, EmptyState, KeyValue, ListItem, StatusText, Text, space } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Share, View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { comidaApi } from './api';
import { joinGroup } from './cartStore';

/** Enlace que abre este pedido de grupo en la app de quien lo recibe. */
const groupLink = (id: string) => `https://lumen.app/comida/grupo/${id}`;

/**
 * Pedido de grupo (COM-14): quien lo abre comparte el enlace; cada persona añade su parte y la paga
 * con su cuenta. Aquí se ve quién ha pedido ya y cuánto, nunca qué platos.
 */
export default function GroupOrderScreen() {
  const { t } = useTranslation();
  const euros = useEuros();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, failed, missing, reload } = useFocusedResource(
    useCallback(() => comidaApi.group(id), [id]),
  );
  const close = useAction(async () => {
    await comidaApi.closeGroup(id);
    await reload();
  });
  const header = <ScreenHeader title={t('comida.group.title')} leading={<BackButton />} />;
  if (!data) {
    return (
      <Screen header={header} onRefresh={reload} failed={failed && !missing} loading={!failed}>
        {missing ? (
          <EmptyState
            icon="carrito"
            title={t('comida.group.gone')}
            text={t('comida.group.goneText')}
          />
        ) : null}
      </Screen>
    );
  }
  const delivery = data.mode === 'domicilio';
  const mine = data.parts.some((part) => part.mine);
  const add = () => {
    joinGroup(data);
    router.push({ pathname: '/comida/restaurante/[id]', params: { id: data.restaurantId } });
  };
  return (
    <Screen
      header={header}
      onRefresh={reload}
      stale={failed}
      footer={
        data.open ? (
          <Button
            label={t(mine ? 'comida.group.addMore' : 'comida.group.addMine')}
            icon="anadir"
            block
            onPress={add}
          />
        ) : undefined
      }
    >
      <View style={{ gap: space[2] }}>
        <Text variant="titleLg" accessibilityRole="header">
          {data.restaurantName}
        </Text>
        <View style={{ flexDirection: 'row' }}>
          <Badge
            label={t(data.open ? 'comida.group.open' : 'comida.group.closed')}
            tone={data.open ? 'success' : 'neutral'}
          />
        </View>
        <Text tone="inkMuted">{t('comida.group.how')}</Text>
      </View>
      <View>
        <KeyValue
          label={t(delivery ? 'comida.delivery' : 'comida.group.pickup')}
          value={delivery ? data.address : data.restaurantName}
          last={!delivery}
        />
        {delivery ? (
          <KeyValue
            label={t('comida.shipping')}
            value={t(data.feePending ? 'comida.group.feePending' : 'comida.group.feePaid')}
            last
          />
        ) : null}
      </View>
      <ListSection title={t('comida.group.parts')}>
        {data.parts.length ? (
          <View>
            {data.parts.map((part, i) => (
              <ListItem
                key={`${part.person?.accountId ?? 'x'}-${i}`}
                icon="perfil"
                title={
                  part.mine
                    ? t('comida.group.you')
                    : (part.person?.displayName ??
                      (part.person ? `@${part.person.username}` : t('comida.group.someone')))
                }
                subtitle={t('comida.group.items', { count: part.itemCount })}
                amount={euros(part.totalCents)}
                last={i === data.parts.length - 1}
              />
            ))}
          </View>
        ) : (
          <Text tone="inkMuted">{t('comida.group.noParts')}</Text>
        )}
      </ListSection>
      {data.open ? (
        <Button
          label={t('comida.group.share')}
          icon="compartir"
          variant="secondary"
          block
          onPress={() =>
            void Share.share({
              message: t('comida.group.shareText', {
                name: data.restaurantName,
                link: groupLink(data.id),
              }),
            })
          }
        />
      ) : null}
      {data.open && data.host ? (
        <Button
          label={t('comida.group.close')}
          variant="ghost"
          block
          loading={close.busy}
          onPress={() => void close.run()}
        />
      ) : null}
      <StatusText message={close.error} />
    </Screen>
  );
}
