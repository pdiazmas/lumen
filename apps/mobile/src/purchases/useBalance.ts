import { useFocusedResource } from '@/api/useFocusedResource';
import { bancoApi } from '@/pillars/banco/api';
import { byCard } from './cardPage';

const loadStatus = async () => (byCard() ? null : bancoApi.status());

/**
 * Lo que hay para pagar en la cuenta de Banco: nulo si no tiene cuenta, sin definir si no se sabe o
 * si esta edición no lleva Banco.
 */
export function useBalance(): number | null | undefined {
  const { data } = useFocusedResource(loadStatus);
  return data ? (data.account?.balanceCents ?? null) : undefined;
}
