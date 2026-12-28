import { ReceivedHomeSchema, ReceivedNoticesSchema } from '@lumen/contracts';
import { authedRequest } from '@/state/session';

/** Inicio unificado y centro de avisos del Núcleo (TRV-02, TRV-04). */
export const centerApi = {
  home: () => authedRequest('/v1/home', { schema: ReceivedHomeSchema }),
  notices: () => authedRequest('/v1/notices?tolerant=1', { schema: ReceivedNoticesSchema }),
  /** Quedan vistos los avisos hasta `until`, la fecha del más reciente que se ha enseñado. */
  markSeen: (until: string) =>
    authedRequest('/v1/notices/seen', { method: 'POST', body: { until } }),
};
