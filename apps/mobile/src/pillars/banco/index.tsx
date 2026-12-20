import { PillarPlaceholder } from '../PillarPlaceholder';

/** Pilar banco. Sus pantallas llegan en su fase del plan; este módulo solo se compila si está en LUMEN_PILLARS. */
export default function BancoPillar() {
  return <PillarPlaceholder pillar="banco" testID="lumen-pillar-module:banco" />;
}
