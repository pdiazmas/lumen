import type { ChatContent } from '@lumen/contracts';
import { citasAppHarness, PIXEL } from '@lumen/server/testing';

type Auth = Record<string, string>;

/**
 * Recorrido completo de Social (puerta de las fases 3 y 5): perfil, seguir, publicar con foto, feed,
 * me gusta y comentario con su aviso, mensaje cifrado y una denuncia que el equipo resuelve con
 * reclamación de la persona afectada.
 */
describe('recorrido de Social', () => {
  const { start, http, user, phone, staffAuth } = citasAppHarness();

  async function publish(auth: Auth, caption: string) {
    const media = await http()
      .put('/v1/social/media')
      .set(auth)
      .set('Content-Type', 'application/octet-stream')
      .send(PIXEL)
      .expect(200);
    const post = await http()
      .post('/v1/social/posts')
      .set(auth)
      .send({
        mediaIds: [media.body.id],
        caption,
        location: null,
        hideLikes: false,
        aiGenerated: false,
        music: null,
      })
      .expect(201);
    return post.body.id as string;
  }

  const feedOf = async (auth: Auth) =>
    (await http().get('/v1/social/feed?mode=para-ti').set(auth).expect(200)).body.posts.map(
      (p: { id: string }) => p.id,
    );

  const text = (value: string): ChatContent => ({
    v: 1,
    id: crypto.randomUUID(),
    sentAt: new Date().toISOString(),
    mode: 'social',
    kind: 'text',
    text: value,
  });

  test('perfil, publicación, feed, interacción, chat cifrado, denuncia y reclamación', async () => {
    await start('social,tienda', { moderation: true, messaging: true, social: true });
    const marta = await user('martasoler');
    const laia = await user('laiagiro');
    const jordi = await user('jordipla');

    await http()
      .put('/v1/social/profile')
      .set(laia.auth)
      .send({
        displayName: 'Laia Giró',
        bio: 'Fotografía en Lleida',
        link: null,
        private: false,
        showVerified: true,
        aiAccount: false,
      })
      .expect(200);
    const follow = await http()
      .post(`/v1/social/follows/${laia.accountId}`)
      .set(marta.auth)
      .expect(201);
    expect(follow.body).toEqual({ following: 'following' });

    const postId = await publish(laia.auth, 'Niebla sobre el Segre #Lleida');
    expect(await feedOf(marta.auth)).toContain(postId);
    await http().post(`/v1/social/posts/${postId}/like`).set(marta.auth).expect(201);
    await http()
      .post(`/v1/social/posts/${postId}/comments`)
      .set(marta.auth)
      .send({ body: '¡Preciosa!' })
      .expect(201);
    const notices = await http().get('/v1/notices').set(laia.auth).expect(200);
    expect(notices.body.unread).toBeGreaterThan(0);

    const martaPhone = await phone(marta);
    const laiaPhone = await phone(laia);
    await martaPhone.send(laia.accountId, text('¿Me pasas la foto del Segre?'));
    const relayed = await http().get('/v1/messaging/messages').set(laia.auth).expect(200);
    expect(JSON.stringify(relayed.body)).not.toContain('Segre');
    expect((await laiaPhone.fetch()).messages.map((m) => m.content)).toMatchObject([
      { mode: 'social', text: '¿Me pasas la foto del Segre?' },
    ]);

    const spam = await publish(jordi.auth, 'Gana 1000 € al día, escríbeme');
    await http()
      .post('/v1/social/reports')
      .set(marta.auth)
      .send({ kind: 'publicacion', targetId: spam, reason: 'spam' })
      .expect(201);
    const moderator = await staffAuth('moderacion');
    const queue = await http().get('/v1/admin/moderation/cases').set(moderator).expect(200);
    expect(queue.body.cases).toMatchObject([
      { origin: 'social', target: 'publicacion', reports: 1 },
    ]);
    const caseId = queue.body.cases[0].id as string;
    await http()
      .post(`/v1/admin/moderation/cases/${caseId}/decision`)
      .set(moderator)
      .send({
        action: 'retirar',
        ground: 'condiciones',
        statement: 'La publicación promete dinero fácil para atraer a otras personas a una estafa.',
        seen: 0,
      })
      .expect(204);

    await http().get(`/v1/social/posts/${spam}`).set(marta.auth).expect(404);
    expect(await feedOf(marta.auth)).not.toContain(spam);
    const affected = await http().get('/v1/moderation').set(jordi.auth).expect(200);
    expect(affected.body.decisions[0]).toMatchObject({ caseId, decision: { action: 'retirar' } });
    await http()
      .post(`/v1/moderation/${caseId}/appeals`)
      .set(jordi.auth)
      .send({ text: 'Era una broma entre amigos, no quería engañar a nadie.' })
      .expect(201);
    const reporter = await http().get('/v1/moderation').set(marta.auth).expect(200);
    expect(reporter.body.reports[0].decision.action).toBe('retirar');
  });
});
