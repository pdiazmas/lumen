import { IdSchema, type RestaurantCard } from '@lumen/contracts';
import { Button, EmptyState, ListItem, Text } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { offerChatDraft } from '@/shell/chatDraft';
import { Choice } from '@/shell/Choice';
import { joinList } from '@/shell/joinList';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { comidaApi } from './api';
import { useOpening } from './texts';
import { firstName } from './HomeModules';

const DAYS_AHEAD = 7;
const DAY_MS = 86_400_000;
const TIMES = ['11:00', '13:30', '14:30', '18:00', '20:30', '21:30'] as const;
type Time = (typeof TIMES)[number];

/** Las horas que se pueden proponer: hoy, solo las que no han pasado. */
const timesOn = (day: number, now: Date): Time[] => {
  const minutes = now.getHours() * 60 + now.getMinutes();
  return TIMES.filter((time) => {
    const [hours, rest] = time.split(':').map(Number);
    return day > 0 || hours! * 60 + rest! > minutes;
  });
};

interface Option {
  restaurant: RestaurantCard;
  note: string;
}

/**
 * Planificador de cita (CIT-25): propone un sitio de los que recomiendan tus amistades, con día y
 * hora, y deja el mensaje escrito en el chat para que lo envíes tú. Si nadie a quien sigues ha
 * recomendado nada, salen los sitios de tu portada.
 */
export default function DatePlan() {
  const { t } = useTranslation();
  const opening = useOpening();
  const peer = IdSchema.safeParse(useLocalSearchParams<{ con?: string }>().con);
  const { data, failed, reload } = useFocusedResource(comidaApi.home);
  const weekday = useFormatDate({ weekday: 'long', day: 'numeric', month: 'short' });
  const [picked, setPicked] = useState<string | null>(null);
  const [day, setDay] = useState(1);
  const [time, setTime] = useState<Time | null>(null);

  /** La hora con la que se calculan las opciones: se mira otra vez al elegir día y al proponer. */
  const [now, setNow] = useState(() => new Date());
  const days = Array.from({ length: DAYS_AHEAD }, (_, i) => i).filter(
    (offset) => timesOn(offset, now).length,
  );
  const times = timesOn(day, now);
  const at = time && times.includes(time) ? time : null;

  const dayText = (offset: number) => weekday(new Date(Date.now() + offset * DAY_MS).toISOString());
  const byFriends: Option[] = (data?.friends ?? []).map(({ restaurant, people, others }) => ({
    restaurant,
    note: t('comida.home.recommendedBy', {
      names: joinList(people.map(firstName), t),
      count: others,
    }),
  }));
  // Donde ya se ha pedido puede salir también en «para ti»: una vez basta.
  const again = data?.again ?? [];
  const others = (data?.forYou ?? []).filter(({ id }) => !again.some((place) => place.id === id));
  const fallback: Option[] = [...again, ...others].map((restaurant) => ({
    restaurant,
    note: t(`comida.cuisine.${restaurant.cuisine}`),
  }));
  const options = byFriends.length ? byFriends : fallback;
  const chosen = options.find(({ restaurant }) => restaurant.id === picked)?.restaurant;

  const propose = () => {
    if (!chosen || !peer.success || !at) return;
    // La pantalla puede quedarse abierta hasta que se pase la hora elegida.
    const current = new Date();
    if (!timesOn(day, current).includes(at)) return setNow(current);
    offerChatDraft(
      peer.data,
      t('comida.plan.message', { place: chosen.name, day: dayText(day), time: at }),
    );
    router.back();
  };
  const header = <ScreenHeader title={t('comida.plan.title')} leading={<BackButton />} />;
  // El mensaje se deja en un chat: sin saber cuál no hay nada que proponer.
  if (!peer.success) {
    return (
      <Screen header={header}>
        <EmptyState
          icon="chat"
          title={t('comida.plan.noChat')}
          text={t('comida.plan.noChatText')}
          action={<Button label={t('nav.mensajes')} onPress={() => router.replace('/mensajes')} />}
        />
      </Screen>
    );
  }
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
      header={header}
      footer={
        options.length ? (
          <Button
            label={t(!chosen ? 'comida.plan.pick' : at ? 'comida.plan.propose' : 'comida.pickTime')}
            variant="primary"
            block
            onPress={chosen && at ? propose : undefined}
          />
        ) : undefined
      }
    >
      {data && !options.length ? (
        <EmptyState
          icon="comida"
          title={t('comida.plan.empty')}
          text={t('comida.plan.emptyText')}
          action={
            <Button label={t('comida.seeRestaurants')} onPress={() => router.push('/comida')} />
          }
        />
      ) : null}
      {options.length ? (
        <>
          <Text tone="inkMuted">
            {t(byFriends.length ? 'comida.plan.intro' : 'comida.plan.introFallback')}
          </Text>
          <ListSection title={t('comida.plan.where')} radiogroup>
            {options.map(({ restaurant, note }, i) => (
              <ListItem
                key={restaurant.id}
                icon="comida"
                title={restaurant.name}
                subtitle={[note, restaurant.where, day === 0 && opening(restaurant)]
                  .filter(Boolean)
                  .join(' · ')}
                selected={picked === restaurant.id}
                last={i === options.length - 1}
                onPress={() => setPicked(restaurant.id)}
              />
            ))}
          </ListSection>
          <Choice
            title={t('comida.plan.day')}
            options={days}
            value={day}
            label={dayText}
            onChange={(chosenDay) => {
              setNow(new Date());
              setDay(chosenDay);
            }}
          />
          <Choice
            title={t('comida.plan.time')}
            options={times}
            value={at}
            label={(value) => value}
            onChange={setTime}
          />
        </>
      ) : null}
    </Screen>
  );
}
