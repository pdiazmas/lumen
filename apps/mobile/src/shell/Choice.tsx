import { Chip, space } from '@lumen/ui';
import { View } from 'react-native';
import { HorizontalRow } from '@/shell/HorizontalRow';
import { SectionTitle } from '@/shell/ListSection';

interface Options<T> {
  title: string;
  options: readonly T[];
  label: (option: T) => string;
  /** Lo que se lee en voz alta, si el texto solo no dice de qué grupo es. */
  spoken?: (option: T) => string;
}

/** Elegir una opción entre unas pocas, en una fila de pastillas; `null` si aún no hay ninguna. */
export function Choice<T extends string | number>({
  title,
  options,
  value,
  label,
  spoken,
  onChange,
}: Options<T> & { value: T | null; onChange: (option: T) => void }) {
  return (
    <View style={{ gap: space[2] }} accessibilityRole="radiogroup" accessibilityLabel={title}>
      <SectionTitle>{title}</SectionTitle>
      <HorizontalRow>
        {options.map((option) => (
          <Chip
            key={option}
            label={label(option)}
            accessibilityLabel={spoken?.(option)}
            selected={value === option}
            onPress={() => onChange(option)}
          />
        ))}
      </HorizontalRow>
    </View>
  );
}

/** Marcar las que hagan falta; pueden quedar todas sin marcar. */
export function MultiChoice<T extends string>({
  title,
  options,
  values,
  label,
  spoken,
  onChange,
}: Options<T> & { values: readonly T[]; onChange: (options: T[]) => void }) {
  return (
    <View style={{ gap: space[2] }} accessibilityLabel={title}>
      <SectionTitle>{title}</SectionTitle>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
        {options.map((option) => (
          <Chip
            key={option}
            label={label(option)}
            accessibilityLabel={spoken?.(option)}
            selected={values.includes(option)}
            onPress={() =>
              onChange(
                values.includes(option)
                  ? values.filter((item) => item !== option)
                  : [...values, option],
              )
            }
          />
        ))}
      </View>
    </View>
  );
}
