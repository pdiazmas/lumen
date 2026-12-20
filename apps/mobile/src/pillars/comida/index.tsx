import { PillarPlaceholder } from '../PillarPlaceholder';

/** Pilar comida. Sus pantallas llegan en su fase del plan; este módulo solo se compila si está en LUMEN_PILLARS. */
export default function ComidaPillar() {
  return <PillarPlaceholder pillar="comida" testID="lumen-pillar-module:comida" />;
}
