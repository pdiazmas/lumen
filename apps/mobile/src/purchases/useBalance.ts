import { useFocusedResource } from '@/api/useFocusedResource';
import { bancoApi } from '@/pillars/banco/api';

/** Lo que hay para pagar en la cuenta de Banco; sin definir mientras no se sepa o si no hay cuenta. */
export function useBalance(): number | undefined {
  const { data } = useFocusedResource(bancoApi.status);
  return data?.account?.balanceCents;
}
