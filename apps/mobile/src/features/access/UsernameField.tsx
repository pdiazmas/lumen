import { UsernameSchema } from '@lumen/contracts';
import { TextField, useAnnouncement, type TextFieldProps } from '@lumen/ui';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { accountApi } from '@/api/identity';

/** `unchecked`: no se ha podido preguntar; se deja seguir porque el servidor lo mira al guardar. */
export type Availability = 'unknown' | 'available' | 'taken' | 'invalid' | 'unchecked';

/** Comprueba la disponibilidad mientras se escribe, con una pausa para no saturar al servidor. */
export function useAvailability(username: string): Availability {
  const [state, setState] = useState<Availability>('unknown');
  useEffect(() => {
    if (!UsernameSchema.safeParse(username).success) {
      setState(username ? 'invalid' : 'unknown');
      return;
    }
    setState('unknown');
    let current = true;
    const timer = setTimeout(() => {
      accountApi
        .usernameAvailable(username)
        .then((r) => current && setState(r.available ? 'available' : 'taken'))
        .catch(() => current && setState('unchecked'));
    }, 400);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [username]);
  return state;
}

/** El @usuario mientras se elige, con lo que se sabe de él debajo. */
export function UsernameField({
  value,
  onChangeText,
  availability,
  error,
  ref,
}: {
  value: string;
  onChangeText: (value: string) => void;
  availability: Availability;
  /** Lo que ha fallado al guardar; si no está libre o no cumple las reglas, eso va antes. */
  error?: string;
  ref?: TextFieldProps['ref'];
}) {
  const { t } = useTranslation();
  const feedback: Record<Availability, { help?: string; error?: string }> = {
    unknown: { help: t('auth.usernameRules') },
    available: { help: t('auth.usernameAvailable') },
    taken: { error: t('auth.usernameTaken') },
    invalid: { error: t('auth.usernameRules') },
    unchecked: { help: t('auth.usernameUnchecked') },
  };
  const { help, error: unavailable } = feedback[availability];
  // Los errores ya se oyen; que está libre solo se veía.
  useAnnouncement(availability === 'available' ? help : null, true);
  return (
    <TextField
      ref={ref}
      testID="campo-usuario"
      label={t('auth.usernameLabel')}
      value={value}
      onChangeText={onChangeText}
      autoCapitalize="none"
      autoCorrect={false}
      help={help}
      error={unavailable ?? error}
      autoComplete="username"
      placeholder="martasoler"
    />
  );
}
