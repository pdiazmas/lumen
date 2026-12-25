'use client';
import { STAFF_KEYS_MAX, type StaffInviteCreated, type StaffKey } from '@lumen/contracts';
import { useState } from 'react';
import { Alert, Button, ConfirmButton, Loaded, Page, Result, Table } from '@/components/ui';
import { api } from '@/lib/api';
import { keyFailure, registerKey, touchKey } from '@/lib/keys';
import { formatDateTime } from '@/lib/text';
import { useAction, type ActionResult, type RunAction } from '@/lib/useAction';
import { useResource } from '@/lib/useResource';

function Keys({ keys, run }: { keys: StaffKey[]; run: RunAction }) {
  return (
    <section className="card" aria-label="Llaves registradas">
      <strong>Llaves registradas</strong>
      {keys.length < 2 ? (
        <Alert title="Solo tienes una llave">
          Si la pierdes, no podrás entrar. Registra otra y guárdala en un sitio distinto.
        </Alert>
      ) : null}
      <p className="mut">Para retirar una hay que tocar cualquiera de las que valen.</p>
      <Table label="Llaves registradas" head={['Llave', 'Registrada', 'Último uso', 'Acción']}>
        {keys.map((key, i) => (
          <tr key={key.id}>
            <td>Llave {i + 1}</td>
            <td>{formatDateTime(key.createdAt)}</td>
            <td>{key.lastUsedAt ? formatDateTime(key.lastUsedAt) : 'Sin usar'}</td>
            <td>
              {keys.length > 1 ? (
                <ConfirmButton
                  small
                  label="Retirar"
                  confirm={`Retirar la llave ${i + 1}`}
                  onConfirm={() =>
                    run(
                      async () =>
                        api('POST', 'keys/removal', { id: key.id, ...(await touchKey()) }),
                      `La llave ${i + 1} ya no sirve para entrar y se han cerrado tus otras sesiones.`,
                    )
                  }
                />
              ) : (
                'Es la única'
              )}
            </td>
          </tr>
        ))}
      </Table>
    </section>
  );
}

/** Registrar otra llave en dos toques: primero una de las que ya valen y después la nueva. */
function AddKey({ onAdded }: { onAdded: () => void }) {
  const [permit, setPermit] = useState<string | null>(null);
  const [result, setResult] = useState<ActionResult | null>(null);
  const step = async (action: () => Promise<ActionResult>) => {
    setResult(null);
    setResult(await action().catch(keyFailure));
  };
  const confirm = () =>
    step(async () => {
      setPermit((await api<StaffInviteCreated>('POST', 'keys', await touchKey())).invite);
      return { text: 'Eres tú. Quita esa llave y conecta la nueva.' };
    });
  const register = (invite: string) =>
    step(async () => {
      await registerKey(invite);
      setPermit(null);
      onAdded();
      return { text: 'Llave registrada. Ya puedes entrar con ella.' };
    });
  return (
    <section className="card" aria-label="Añadir otra llave">
      <strong>Añadir otra llave</strong>
      <p className="mut">Primero tocas la llave con la que entras y después la nueva.</p>
      {permit ? (
        <Button onClick={() => register(permit)}>Registrar la llave nueva</Button>
      ) : (
        <Button onClick={confirm}>Confirmar con mi llave</Button>
      )}
      <Result value={result} />
    </section>
  );
}

/** Llaves físicas propias (PER-13): la de reserva evita quedarse fuera del panel. */
export default function KeysPage() {
  const keys = useResource(() => api<StaffKey[]>('GET', 'keys'), []);
  const { result, run } = useAction(keys.reload);
  return (
    <Page title="Mis llaves">
      <Loaded resource={keys}>
        {(list) => (
          <>
            <Keys keys={list} run={run} />
            <Result value={result} />
            {list.length < STAFF_KEYS_MAX ? <AddKey onAdded={keys.reload} /> : null}
          </>
        )}
      </Loaded>
    </Page>
  );
}
