import { setDraftPhotos, uploadOnce, usePostDraft } from '@/pillars/social/draft';
import { useSession } from '@/state/session';
import { signedIn } from '@/testing/router';

describe('El borrador de publicación es de quien lo eligió (SOC-04)', () => {
  test('al cerrar sesión no quedan ni las fotos elegidas ni lo ya subido', async () => {
    signedIn();
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 204,
      json: async () => ({}),
    })) as unknown as typeof fetch;
    const photo = { uri: 'file:///uno.jpg', width: 100, height: 100 };
    const upload = jest.fn(async () => ({ id: 'a' }));
    setDraftPhotos([photo]);
    await uploadOnce(photo, upload);

    await useSession.getState().signOut();

    expect(usePostDraft.getState().photos).toEqual([]);
    await uploadOnce(photo, upload);
    expect(upload).toHaveBeenCalledTimes(2);
  });
});
