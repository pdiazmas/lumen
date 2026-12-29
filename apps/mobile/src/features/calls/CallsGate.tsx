import { EmptyState } from '@lumen/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { CallManager } from '@/calls/manager';
import { useCall } from '@/calls/useCall';
import { MessagingGate } from '@/features/messaging/MessagingGate';
import type { MessagingRuntime } from '@/messaging/runtime';

/** Lo de las llamadas, donde las hay: en el navegador todavía no, y se dice (D-288). */
export function CallsGate({
  children,
}: {
  children: (runtime: MessagingRuntime, calls: CallManager) => ReactNode;
}) {
  const { t } = useTranslation();
  const { calls } = useCall();
  return (
    <MessagingGate>
      {(runtime) =>
        calls ? (
          children(runtime, calls)
        ) : (
          <EmptyState icon="telefono" title={t('calls.notHere')} text={t('calls.notHereText')} />
        )
      }
    </MessagingGate>
  );
}
