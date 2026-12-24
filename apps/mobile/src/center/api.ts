import { HomeSchema, NoticesSchema } from '@lumen/contracts';
import { authedRequest } from '@/state/session';

/** Inicio unificado y centro de avisos del Núcleo (TRV-02, TRV-04). */
export const centerApi = {
  home: () => authedRequest('/v1/home', { schema: HomeSchema }),
  notices: () => authedRequest('/v1/notices', { schema: NoticesSchema }),
  markSeen: () => authedRequest('/v1/notices/seen', { method: 'POST' }),
};
