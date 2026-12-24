import { Readable } from 'node:stream';
import type { VideoUploadQuery } from '@lumen/contracts';
import { PEOPLE, syntheticPhoto, syntheticVideo, uploadPhoto } from '../testing';
import { socialHarness } from './harness';

const { marta: MARTA, laia: LAIA, jordi: JORDI } = PEOPLE;
const { env, social } = socialHarness();

let source: Buffer;
beforeAll(async () => {
  source = await syntheticVideo();
});

const uploadVideo = (owner: string, query: Partial<VideoUploadQuery> = {}) =>
  social().media.uploadVideo(owner, Readable.from([source]), {
    filtro: 'normal',
    inicio: 0,
    ...query,
  });

const read = async (stream: Readable) => {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
};

const base = { caption: '', location: null, hideLikes: false, aiGenerated: false, music: null };

describe('Vídeos y Reels (SOC-05, SOC-06, SEC-31)', () => {
  test('se recortan, se filtran y se recodifican sin metadatos', async () => {
    const video = await uploadVideo(MARTA, { filtro: 'mono', inicio: 1, fin: 3 });
    expect(video).toMatchObject({ kind: 'video', width: 1080, height: 608 });
    expect(video.durationMs).toBeGreaterThanOrEqual(1900);
    expect(video.durationMs).toBeLessThanOrEqual(2200);
    const stored = [...env().blobs.objects.entries()];
    expect(stored.map(([key]) => key.slice(-4)).sort()).toEqual(['.jpg', '.mp4']);
    for (const [, bytes] of stored) {
      expect(bytes.includes(Buffer.from('+41.6176'))).toBe(false);
      expect(bytes.includes(Buffer.from('Marta Soler'))).toBe(false);
    }
  });

  test('rechaza lo que no es vídeo y los recortes imposibles', async () => {
    await expect(
      social().media.uploadVideo(MARTA, Readable.from([await syntheticPhoto(64, 64)]), {
        filtro: 'normal',
        inicio: 0,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(uploadVideo(MARTA, { inicio: 10 })).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
  });

  test('un vídeo solo es un reel; con fotos, un carrusel', async () => {
    await social().follows.follow(LAIA, MARTA);
    const video = await uploadVideo(MARTA);
    const subtitled = await social().media.setDetails(MARTA, video.id, {
      subtitles: [{ startMs: 0, endMs: 1500, text: 'Hola' }],
      overlay: 'Coca de recapte',
    });
    expect(subtitled.overlay).toBe('Coca de recapte');
    const reel = await social().posts.create(MARTA, {
      ...base,
      mediaIds: [video.id],
      music: { title: 'Sonido original', artist: 'Marta Soler' },
    });
    expect(reel).toMatchObject({ reel: true, music: { title: 'Sonido original' } });
    expect(reel.media[0]).toMatchObject({ kind: 'video', subtitles: [{ text: 'Hola' }] });
    const photo = await uploadPhoto(social(), MARTA);
    const clip = await uploadVideo(MARTA);
    const carousel = await social().posts.create(MARTA, { ...base, mediaIds: [photo.id, clip.id] });
    expect(carousel.reel).toBe(false);

    expect((await social().feed.reels(LAIA)).posts.map((p) => p.id)).toEqual([reel.id]);
    // «Siguiendo» solo trae los reels de las cuentas que se siguen: Laia sigue a Marta; Jordi, no.
    const followed = async (viewer: string) =>
      (await social().feed.reels(viewer, undefined, 'siguiendo')).posts.map((p) => p.id);
    expect(await followed(LAIA)).toEqual([reel.id]);
    expect(await followed(JORDI)).toEqual([]);
    const tab = await social().posts.byAuthor(LAIA, MARTA, undefined, true);
    expect(tab.posts.map((p) => p.id)).toEqual([reel.id]);
    await expect(
      social().media.setDetails(MARTA, video.id, { subtitles: [], overlay: null }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  test('se sirven por trozos y con portada a quien puede verlos', async () => {
    const video = await uploadVideo(MARTA);
    await social().posts.create(MARTA, { ...base, mediaIds: [video.id] });
    const whole = await social().media.open(LAIA, video.id);
    expect(whole.contentType).toBe('video/mp4');
    const part = await social().media.open(LAIA, video.id, { start: 10, end: 19 });
    expect(part.range).toEqual({ start: 10, end: 19 });
    expect((await read(part.stream)).length).toBe(10);
    const poster = await read(await social().media.poster(LAIA, video.id));
    expect(poster.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
    env().identity.block(MARTA, JORDI);
    await expect(social().media.open(JORDI, video.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  test('una historia también puede ser un vídeo', async () => {
    const video = await uploadVideo(MARTA, { fin: 2 });
    const story = await social().stories.create(MARTA, {
      mediaId: video.id,
      audience: 'todos',
      stickers: [],
    });
    expect(story.media).toMatchObject({ kind: 'video' });
  });
});
