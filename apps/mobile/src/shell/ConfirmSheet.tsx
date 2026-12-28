import { Button, Sheet, StatusText, Text, space } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useAction, type ErrorMessages } from '@/api/useAction';

/** Confirmación antes de borrar: explica qué pasa y pide pulsar otra vez. */
export function ConfirmSheet({
  title,
  text,
  confirmLabel = title,
  cancelLabel,
  danger,
  messages,
  children,
  onConfirm,
  onClose,
}: {
  title: string;
  text: string;
  /** Lo que dice el botón, si el título es largo. */
  confirmLabel?: string;
  /** Si lo que se confirma ya es cancelar algo, «Cancelar» a secas se confunde. */
  cancelLabel?: string;
  /** Borra o corta algo que no se puede recuperar: el botón va en rojo. */
  danger?: boolean;
  /** Qué decir si falla por algo concreto de esta pantalla. */
  messages?: ErrorMessages;
  /** Lo que haya que rellenar antes de confirmar. */
  children?: ReactNode;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const action = useAction(onConfirm, messages);
  return (
    <Sheet visible title={title} onClose={onClose} busy={action.busy}>
      <View style={{ gap: space[3] }}>
        <Text tone="inkMuted">{text}</Text>
        {children}
        <StatusText message={action.error} />
        <Button
          label={confirmLabel}
          variant={danger ? 'danger' : 'solid'}
          block
          loading={action.busy}
          onPress={() => void action.run()}
        />
        <Button
          label={cancelLabel ?? t('common.cancel')}
          variant="ghost"
          block
          disabled={action.busy}
          onPress={onClose}
        />
      </View>
    </Sheet>
  );
}
