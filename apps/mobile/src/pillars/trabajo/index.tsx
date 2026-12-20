import { PillarPlaceholder } from '../PillarPlaceholder';

/** Pilar trabajo. Sus pantallas llegan en su fase del plan; este módulo solo se compila si está en LUMEN_PILLARS. */
export default function TrabajoPillar() {
  return <PillarPlaceholder pillar="trabajo" testID="lumen-pillar-module:trabajo" />;
}
