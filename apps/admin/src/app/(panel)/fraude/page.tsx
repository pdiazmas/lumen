import { Unavailable } from '@/components/ui';

export default function Fraud() {
  return (
    <Unavailable
      title="Fraude"
      reason="Las alertas de fraude llegan con el pilar Banco. El número de tarjeta nunca se mostrará: solo los cuatro últimos dígitos."
    />
  );
}
