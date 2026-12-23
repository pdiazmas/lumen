import { useFocusedResource } from '@/api/useFocusedResource';
import { bancoApi } from './api';
import { OpenAccount } from './OpenAccount';

/**
 * Una sección de Banco abierta sin tener cuenta (tarjetas, enviar, huchas): en vez de un error,
 * lo mismo que la portada, abrir la cuenta.
 */
export function AccountGate({ onOpened }: { onOpened: () => void }) {
  const { data: status } = useFocusedResource(bancoApi.status);
  return status && !status.account ? (
    <OpenAccount verified={status.verified} onOpened={onOpened} />
  ) : null;
}
