import type { Movement } from '@lumen/contracts';
import { Avatar, ListItem } from '@lumen/ui';
import { router } from 'expo-router';
import { useFormatDate } from '@/shell/useFormatDate';
import { personName, useMovementText } from './useMovementText';

/** Una fila de movimiento (lm-list-item): quién o qué, cuándo y el importe con signo. */
export function MovementRow({ movement, last }: { movement: Movement; last: boolean }) {
  const date = useFormatDate({
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
  const { title, amount, incoming } = useMovementText()(movement);
  const { counterparty, concept, at } = movement;
  return (
    <ListItem
      icon={counterparty ? undefined : 'tarjeta'}
      leading={
        counterparty ? (
          <Avatar name={personName(counterparty)} verified={counterparty.verified} />
        ) : undefined
      }
      title={title}
      subtitle={concept ? `${date(at)} · ${concept}` : date(at)}
      amount={amount}
      incoming={incoming}
      last={last}
      onPress={() =>
        router.push({ pathname: '/banco/movimiento/[id]', params: { id: movement.id } })
      }
    />
  );
}
