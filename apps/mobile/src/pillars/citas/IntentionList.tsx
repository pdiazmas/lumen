import { IntentionSchema, type Intention } from '@lumen/contracts';
import { ListItem } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { ListSection } from '@/shell/ListSection';

/** ¿Qué buscas? (CIT-02, m-cit-alta): una sola opción. */
export function IntentionList({
  value,
  onChange,
}: {
  value: Intention | null;
  onChange: (value: Intention) => void;
}) {
  const { t } = useTranslation();
  const options = IntentionSchema.options;
  return (
    <ListSection radiogroup title={t('citas.lookingFor')}>
      {options.map((option, i) => (
        <ListItem
          key={option}
          title={t(`citas.intention.${option}`)}
          selected={option === value}
          last={i === options.length - 1}
          onPress={() => onChange(option)}
        />
      ))}
    </ListSection>
  );
}
