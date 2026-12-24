import { Text, TextField, space } from '@lumen/ui';
import { useRef, useState, type ComponentRef } from 'react';
import { useTranslation } from 'react-i18next';
import { TextInput, View } from 'react-native';

type Parts = { day: string; month: string; year: string };

const split = (iso: string): Parts => {
  const [year = '', month = '', day = ''] = iso ? iso.split('-') : [];
  return { day, month, year };
};

/** AAAA-MM-DD solo con los tres campos completos; si falta alguno, cadena vacía. */
const join = ({ day, month, year }: Parts) =>
  day && month && year.length === 4
    ? `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
    : '';

const digits = (text: string) => text.replace(/\D/g, '');

/**
 * Fecha de nacimiento en tres campos numéricos (día, mes y año): con teclado numérico, sin guiones
 * que el teclado de iOS cambie por otros signos y en el orden en que se dice en es, ca y en-GB.
 */
export function BirthDateField({
  value,
  error,
  onChange,
}: {
  value: string;
  error?: string;
  onChange: (iso: string) => void;
}) {
  const { t } = useTranslation();
  const [parts, setParts] = useState(() => split(value));
  const month = useRef<ComponentRef<typeof TextInput>>(null);
  const year = useRef<ComponentRef<typeof TextInput>>(null);
  // Al completar el día o el mes, el cursor pasa solo al campo siguiente.
  const nextField = { day: month, month: year, year: null } as const;
  const update = (change: Partial<Parts>) => {
    const next = { ...parts, ...change };
    setParts(next);
    onChange(join(next));
  };
  const field = (key: keyof Parts, maxLength: number, placeholder: string) => (
    <View style={{ flex: key === 'year' ? 1.6 : 1 }}>
      <TextField
        ref={key === 'month' ? month : key === 'year' ? year : undefined}
        label={t(`citas.birth${key[0]!.toUpperCase()}${key.slice(1)}`)}
        value={parts[key]}
        onChangeText={(text) => {
          const clean = digits(text);
          update({ [key]: clean });
          if (clean.length === maxLength && parts[key].length < maxLength)
            nextField[key]?.current?.focus();
        }}
        placeholder={placeholder}
        maxLength={maxLength}
        accessibilityHint={error}
        keyboardType="number-pad"
      />
    </View>
  );
  return (
    <View style={{ gap: space[2] }}>
      <Text variant="label" accessibilityRole="header">
        {t('citas.birthDate')}
      </Text>
      <View style={{ flexDirection: 'row', gap: space[3] }}>
        {field('day', 2, t('citas.birthDayHint'))}
        {field('month', 2, t('citas.birthMonthHint'))}
        {field('year', 4, t('citas.birthYearHint'))}
      </View>
      <Text
        variant="bodySm"
        tone={error ? 'danger' : 'inkMuted'}
        accessibilityRole={error ? 'alert' : undefined}
        accessibilityLiveRegion={error ? 'polite' : 'none'}
      >
        {error ?? t('citas.birthDateHelp')}
      </Text>
    </View>
  );
}
