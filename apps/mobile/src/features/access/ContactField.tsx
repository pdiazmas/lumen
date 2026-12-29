import type { Destination } from '@lumen/contracts';
import { TextField, type TextFieldProps } from '@lumen/ui';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { parseContact } from './contact';

type Channel = Destination['channel'];

/** Sin escribir este tiempo se da lo escrito por acabado. */
const TYPING_PAUSE_MS = 2000;

const FIELDS = {
  phone: {
    label: 'auth.phoneLabel',
    invalid: 'auth.phoneInvalid',
    placeholder: '612 345 678',
    keyboardType: 'phone-pad',
    autoComplete: 'tel',
  },
  email: {
    label: 'auth.emailLabel',
    invalid: 'auth.emailInvalid',
    placeholder: 'marta@ejemplo.com',
    keyboardType: 'email-address',
    autoComplete: 'email',
  },
} as const;

/** Campo de teléfono o de correo. Avisa del formato al hacer una pausa o al salir, no a media palabra. */
export function ContactField({
  channel,
  value,
  onChange,
  onSubmit,
  missing,
  error,
  ref,
}: {
  channel: Channel;
  value: string;
  onChange: (typed: string) => void;
  onSubmit: () => void;
  /** Se ha intentado seguir sin escribir uno que valga. */
  missing: boolean;
  error: string | null;
  ref?: TextFieldProps['ref'];
}) {
  const { t } = useTranslation();
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    const pause = setTimeout(() => setChecked(true), TYPING_PAUSE_MS);
    return () => clearTimeout(pause);
  }, [value]);
  const field = FIELDS[channel];
  const invalid = missing || (checked && value.trim() !== '' && !parseContact(channel, value));
  return (
    <TextField
      ref={ref}
      testID="campo-contacto"
      label={t(field.label)}
      help={t('auth.codeHelp')}
      error={invalid ? t(field.invalid) : (error ?? undefined)}
      value={value}
      onChangeText={(text) => {
        setChecked(false);
        onChange(text);
      }}
      onBlur={() => setChecked(true)}
      onSubmitEditing={onSubmit}
      keyboardType={field.keyboardType}
      autoComplete={field.autoComplete}
      autoCapitalize="none"
      autoCorrect={false}
      placeholder={field.placeholder}
    />
  );
}
