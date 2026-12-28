import { useFocusedResource } from '@/api/useFocusedResource';
import { bancoApi } from '@/pillars/banco/api';

/** Lo que hay para pagar en la cuenta de Banco: nulo si no tiene cuenta, sin definir si no se sabe. */
export function useBalance(): number | null | undefined {
  const { data } = useFocusedResource(bancoApi.status);
  return data ? (data.account?.balanceCents ?? null) : undefined;
}
