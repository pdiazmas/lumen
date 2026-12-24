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
import { firstName } from './HomeModules';

const DAYS_AHEAD = 7;
const DAY_MS = 86_400_000;
const TIMES = ['13:30', '14:30', '20:30', '21:30'] as const;
type Time = (typeof TIMES)[number];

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
  const peer = IdSchema.safeParse(useLocalSearchParams<{ con?: string }>().con);
  const { data, failed, reload } = useFocusedResource(comidaApi.home);
  const weekday = useFormatDate({ weekday: 'long', day: 'numeric', month: 'short' });
  const [picked, setPicked] = useState<string | null>(null);
  const [day, setDay] = useState(1);
  const [wanted, setTime] = useState<Time>('21:30');
  // Hoy, solo las horas que aún no han pasado.
  const now = new Date();
  const clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const times = day ? TIMES : TIMES.filter((value) => value > clock);
  const time = times.includes(wanted) ? wanted : times[0];

  const dayText = (offset: number) => weekday(new Date(Date.now() + offset * DAY_MS).toISOString());
  const byFriends: Option[] = (data?.friends ?? []).map(({ restaurant, people, others }) => ({
    restaurant,
    note: t('comida.home.recommendedBy', {
      names: joinList(people.map(firstName), t),
      count: others,
    }),
  }));
  const fallback: Option[] = [...(data?.again ?? []), ...(data?.forYou ?? [])].map(
    (restaurant) => ({ restaurant, note: t(`comida.cuisine.${restaurant.cuisine}`) }),
  );
  const options = byFriends.length ? byFriends : fallback;
  const chosen = options.find(({ restaurant }) => restaurant.id === picked)?.restaurant;

  const propose = () => {
    if (!chosen || !time || !peer.success) return;
    offerChatDraft(
      peer.data,
      t('comida.plan.message', { place: chosen.name, day: dayText(day), time }),
    );
    router.back();
  };
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      header={<ScreenHeader title={t('comida.plan.title')} leading={<BackButton />} />}
      footer={
        options.length ? (
          <Button
            label={t('comida.plan.propose')}
            variant="primary"
            block
            onPress={chosen && time && peer.success ? propose : undefined}
          />
        ) : undefined
      }
    >
      {data && !options.length ? (
        <EmptyState
          icon="comida"
          title={t('comida.plan.empty')}
          text={t('comida.plan.emptyText')}
          action={<Button label={t('comida.plan.browse')} onPress={() => router.push('/comida')} />}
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
                subtitle={note}
                selected={picked === restaurant.id}
                last={i === options.length - 1}
                onPress={() => setPicked(restaurant.id)}
              />
            ))}
          </ListSection>
          <Choice
            title={t('comida.plan.day')}
            options={Array.from({ length: DAYS_AHEAD }, (_, i) => i)}
            value={day}
            label={dayText}
            onChange={setDay}
          />
          <Choice
            title={t('comida.plan.time')}
            options={times}
            value={time ?? null}
            label={(value) => value}
            onChange={setTime}
          />
        </>
      ) : null}
    </Screen>
  );
}
