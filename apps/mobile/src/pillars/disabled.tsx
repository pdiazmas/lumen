import { Redirect } from 'expo-router';

/** Sustituye a un pilar apagado en compilación: su código no entra en el binario (TRV-18). */
export default function DisabledPillar() {
  return <Redirect href="/inicio" />;
}

/** Un pilar apagado no aporta políticas de chat (ver src/pillars/policies.ts). */
export const modePolicies = {};
