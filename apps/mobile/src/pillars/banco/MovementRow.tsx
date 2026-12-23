import type { Movement } from '@lumen/contracts';
import { Avatar, ListItem, type IconName } from '@lumen/ui';
import { router } from 'expo-router';
import { useFormatDate } from '@/shell/useFormatDate';
import { personName, useMovementText } from './useMovementText';

/** Sin persona al otro lado, el icono dice de qué va: hucha, recarga o, si no, tarjeta. */
const KIND_ICON: Partial<Record<Movement['kind'], IconName>> = {
  hucha: 'guardar',
  recarga: 'anadir',
};

/** Una fila de movimiento (lm-list-item): quién o qué, cuándo y el importe con signo. */
export function MovementRow({ movement, last }: { movement: Movement; last: boolean }) {
  const date = useFormatDate({
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
  const { title, amount, incoming, note } = useMovementText()(movement);
  const { counterparty, at } = movement;
  return (
    <ListItem
      icon={counterparty ? undefined : (KIND_ICON[movement.kind] ?? 'tarjeta')}
      leading={
        counterparty ? (
          <Avatar name={personName(counterparty)} verified={counterparty.verified} />
        ) : undefined
      }
      title={title}
      subtitle={note ? `${date(at)} · ${note}` : date(at)}
      amount={amount}
      incoming={incoming}
      last={last}
      onPress={() =>
        router.push({ pathname: '/banco/movimiento/[id]', params: { id: movement.id } })
      }
    />
  );
}
