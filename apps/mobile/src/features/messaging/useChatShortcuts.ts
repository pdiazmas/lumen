import type { ModeKey } from '@lumen/contracts';
import type { IconName } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { isCompiled } from '@/pillars/registry';

export interface ChatShortcut {
  icon: IconName;
  label: string;
  run: () => void;
}

/**
 * Atajos a otros pilares desde un chat entre dos personas (MSG-29, CIT-25 a 27): pagar, pedir o
 * dividir con quien hablas y reservar o pedir comida. En Citas no se ofrece pedir dinero ni dividir:
 * es lo primero que hace una estafa (CIT-24). Solo abren la pantalla del pilar con la
 * persona ya puesta; el pago se confirma allí, en su hoja de pago.
 */
export function useChatShortcuts(
  peerId: string,
  enabled: boolean,
  mode: ModeKey = 'social',
): ChatShortcut[] {
  const { t } = useTranslation();
  if (!enabled) return [];
  // A quien se conoce por Citas, el dinero va con un aviso (CIT-24).
  const from = mode === 'dating' ? { desde: 'citas' } : {};
  const banco: ChatShortcut[] = [
    {
      icon: 'enviar',
      label: t('messages.shortcut.send'),
      run: () => router.push({ pathname: '/banco/importe', params: { para: peerId, ...from } }),
    },
    ...(mode === 'dating'
      ? []
      : [
          {
            icon: 'descargar' as const,
            label: t('messages.shortcut.request'),
            run: () =>
              router.push({ pathname: '/banco/importe', params: { para: peerId, modo: 'pedir' } }),
          },
          {
            icon: 'compartir' as const,
            label: t('messages.shortcut.split'),
            run: () => router.push({ pathname: '/banco/dividir', params: { con: peerId } }),
          },
        ]),
  ];
  const comida: ChatShortcut[] = [
    {
      icon: 'comida',
      label: t('messages.shortcut.food'),
      run: () => router.push({ pathname: '/comida', params: { volver: '1' } }),
    },
    // En un chat de Citas, además: proponer un sitio de los que recomiendan tus amistades (CIT-25).
    ...(mode === 'dating'
      ? [
          {
            icon: 'calendario' as const,
            label: t('messages.shortcut.plan'),
            run: () => router.push({ pathname: '/comida/plan', params: { con: peerId } }),
          },
        ]
      : []),
  ];
  return [...(isCompiled('banco') ? banco : []), ...(isCompiled('comida') ? comida : [])];
}
