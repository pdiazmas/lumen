import type { Moderation } from '@lumen/moderation';
import { MODERATION } from '../moderation/tokens';
import { citasAppHarness } from '../testing/citas-app';
import { PIXEL } from '../testing/e2e';

describe('lo que se publica en Social pasa por la moderación (TRV-07, TRV-22)', () => {
  const { start, http, user, service } = citasAppHarness();

  test('publicación (también al editarla), comentario, historia, evento y denuncia', async () => {
    await start('', { moderation: true, social: true });
    const marta = await user('martasoler');
    const laia = await user('laiagiro');
    const { intake } = service<Moderation>(MODERATION);
    const screen = jest.spyOn(intake, 'screen');
    const report = jest.spyOn(intake, 'report');
    const upload = async () =>
      (
        await http()
          .put('/v1/social/media')
          .set(marta.auth)
          .set('Content-Type', 'application/octet-stream')
          .send(PIXEL)
          .expect(200)
      ).body.id as string;
    const screened = (target: string, text: string) =>
      expect(screen).toHaveBeenLastCalledWith(
        expect.objectContaining({ origin: 'social', target, accountId: marta.accountId }),
        text,
      );
    const fields = { location: null, hideLikes: false, music: null };

    const mediaIds = [await upload()];
    const post = await http()
      .post('/v1/social/posts')
      .set(marta.auth)
      .send({ ...fields, mediaIds, caption: 'Uno', aiGenerated: false })
      .expect(201);
    screened('publicacion', 'Uno');
    await http()
      .put(`/v1/social/posts/${post.body.id}`)
      .set(marta.auth)
      .send({ ...fields, mediaIds, caption: 'Dos' })
      .expect(200);
    screened('publicacion', 'Dos');
    await http()
      .post(`/v1/social/posts/${post.body.id}/comments`)
      .set(marta.auth)
      .send({ body: 'Tres' })
      .expect(201);
    screened('comentario', 'Tres');
    await http()
      .post('/v1/social/stories')
      .set(marta.auth)
      .send({
        mediaId: await upload(),
        audience: 'todos',
        stickers: [{ kind: 'pregunta', prompt: 'Cuatro' }],
      })
      .expect(201);
    screened('historia', 'Cuatro');
    await http().post(`/v1/social/follows/${marta.accountId}`).set(laia.auth).expect(201);
    await http()
      .post('/v1/social/events')
      .set(marta.auth)
      .send({
        ...{ title: 'Cinco', place: 'Seis', description: 'Siete', pot: false },
        startsAt: new Date(Date.now() + 48 * 3600_000).toISOString(),
        guests: [laia.accountId],
      })
      .expect(201);
    screened('evento', 'Cinco\nSeis\nSiete');
    await http()
      .post('/v1/social/reports')
      .set(laia.auth)
      .send({ kind: 'publicacion', targetId: post.body.id, reason: 'spam' })
      .expect(201);
    expect(report).toHaveBeenCalledWith(
      expect.objectContaining({
        origin: 'social',
        targetId: post.body.id,
        accountId: marta.accountId,
        reporterId: laia.accountId,
        text: 'Dos',
      }),
    );
  });
});
