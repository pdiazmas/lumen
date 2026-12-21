import type { Filter } from '@lumen/contracts';
import { Chip, space } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';
import { FILTER_PREVIEW, FILTERS } from './filters';

/** Normal, Cálido, Mono, Grano y Noche (m-soc-camara, m-soc-editor-video). */
export function FilterChips({ value, onChange }: { value: Filter; onChange: (f: Filter) => void }) {
  const { t } = useTranslation();
  return (
    <ScrollView
      horizontal
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ gap: space[2] }}
    >
      {FILTERS.map((f) => (
        <Chip
          key={f.key}
          label={t(f.label)}
          selected={value === f.key}
          onPress={() => onChange(f.key)}
        />
      ))}
    </ScrollView>
  );
}

/** Capa con la vista previa del filtro, encima de la cámara o del vídeo. */
export function FilterPreview({ filter }: { filter: Filter }) {
  const style = FILTER_PREVIEW[filter];
  return style ? (
    <View pointerEvents="none" style={[{ position: 'absolute', inset: 0 }, style]} />
  ) : null;
}
