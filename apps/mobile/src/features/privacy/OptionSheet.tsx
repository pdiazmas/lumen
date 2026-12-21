import { ListItem, Sheet } from '@lumen/ui';
import { View } from 'react-native';

/** Hoja con opciones excluyentes: al elegir una se cierra. */
export function OptionSheet<T extends string>({
  title,
  options,
  value,
  label,
  onSelect,
  onClose,
}: {
  title: string;
  options: readonly T[];
  value: T;
  label: (option: T) => string;
  onSelect: (option: T) => void;
  onClose: () => void;
}) {
  return (
    <Sheet visible title={title} onClose={onClose}>
      <View accessibilityRole="radiogroup" accessibilityLabel={title}>
        {options.map((option, i) => (
          <ListItem
            key={option}
            title={label(option)}
            selected={option === value}
            last={i === options.length - 1}
            onPress={() => onSelect(option)}
          />
        ))}
      </View>
    </Sheet>
  );
}
