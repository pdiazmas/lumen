import type { Filter } from '@lumen/contracts';
import { Chip } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { FILTER_PREVIEW, FILTERS } from './filters';
import { HorizontalRow } from '@/shell/HorizontalRow';

/** Normal, Cálido, Mono, Grano y Noche (m-soc-camara, m-soc-editor-video). */
export function FilterChips({ value, onChange }: { value: Filter; onChange: (f: Filter) => void }) {
  const { t } = useTranslation();
  return (
    <HorizontalRow>
      {FILTERS.map((f) => (
        <Chip
          key={f.key}
          label={t(f.label)}
          selected={value === f.key}
          onPress={() => onChange(f.key)}
        />
      ))}
    </HorizontalRow>
  );
}

/** Capa con la vista previa del filtro, encima de la cámara o del vídeo. */
export function FilterPreview({ filter }: { filter: Filter }) {
  const style = FILTER_PREVIEW[filter];
  return style ? (
    <View pointerEvents="none" style={[{ position: 'absolute', inset: 0 }, style]} />
  ) : null;
}
