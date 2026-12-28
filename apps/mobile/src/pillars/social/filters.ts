import type { Filter } from '@lumen/contracts';
import type { ViewStyle } from 'react-native';

export const FILTERS: { key: Filter; label: string }[] = [
  { key: 'normal', label: 'social.filterNormal' },
  { key: 'calido', label: 'social.filterWarm' },
  { key: 'mono', label: 'social.filterMono' },
  { key: 'grano', label: 'social.filterGrain' },
  { key: 'noche', label: 'social.filterNight' },
];

/**
 * Aproximación del filtro sobre la vista previa (una capa encima). El de verdad lo aplica el
 * servidor al recodificar, igual en iPhone, Android y web (SOC-31).
 */
export const FILTER_PREVIEW: Record<Filter, ViewStyle | null> = {
  normal: null,
  calido: { backgroundColor: 'rgba(255,150,40,0.16)' },
  mono: { backgroundColor: '#808080', mixBlendMode: 'saturation' },
  grano: { backgroundColor: 'rgba(128,128,128,0.14)' },
  noche: { backgroundColor: 'rgba(10,40,120,0.28)' },
};
