import { SHIPPING_ADDRESS_MAX } from '@lumen/contracts';
import { Button, Sheet, StatusText, Text, TextField } from '@lumen/ui';
import type { ComponentProps, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { isFullAddress } from './shipping';

/**
 * Hoja para contar algo en un pedido: qué ha pasado, por qué se devuelve o el número de seguimiento.
 * El texto lo guarda quien la abre, así que cerrarla sin querer no lo borra.
 */
export function TextSheet({
  title,
  text,
  label,
  value,
  onChange,
  max,
  min = 0,
  help,
  valid = true,
  line,
  children,
  sendLabel,
  onSend,
  onClose,
}: {
  title: string;
  /** Qué va a pasar al enviarlo. */
  text: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  max: number;
  /** Letras que hacen falta; con 0 es opcional. */
  min?: number;
  /** Cómo escribirlo, si no se entiende solo. */
  help?: string;
  /** Lo escrito sirve; si no, no se envía. */
  valid?: boolean;
  /** Una sola línea (un código), en vez de un texto. */
  line?: boolean;
  /** Lo que se añade a lo escrito, como unas fotos. */
  children?: ReactNode;
  sendLabel: string;
  onSend: (text: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const typed = value.trim();
  const send = useAction(() => onSend(typed));
  return (
    <Sheet visible title={title} onClose={onClose}>
      <Text tone="inkMuted">{text}</Text>
      <TextField
        label={label}
        help={help ?? (min ? undefined : t('common.optional'))}
        value={value}
        onChangeText={onChange}
        maxLength={max}
        multiline={!line}
        autoCorrect={!line}
      />
      {children}
      <StatusText message={send.error} />
      <Button
        label={sendLabel}
        block
        loading={send.busy}
        onPress={typed.length >= min && valid ? () => void send.run() : undefined}
      />
    </Sheet>
  );
}

/** Decir a dónde se mandan las devoluciones, sin pasar por los demás datos de la tienda. */
export function ReturnAddressSheet(
  sheet: Pick<ComponentProps<typeof TextSheet>, 'value' | 'onChange' | 'onSend' | 'onClose'>,
) {
  const { t } = useTranslation();
  return (
    <TextSheet
      {...sheet}
      title={t('tienda.sell.addAddressGo')}
      text={t('tienda.sell.addAddressText')}
      label={t('tienda.sell.returnAddress')}
      min={1}
      help={t('tienda.sell.returnAddressHelp')}
      valid={isFullAddress(sheet.value)}
      max={SHIPPING_ADDRESS_MAX}
      sendLabel={t('common.save')}
    />
  );
}
