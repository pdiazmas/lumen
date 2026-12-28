/** Datos sintéticos de Social para las pruebas de la app. */
import type { Media, Post } from '@lumen/contracts';

export const JORDI = {
  accountId: '01900000-0000-7000-8000-000000000003',
  username: 'jordimas',
  displayName: 'Jordi Mas',
  verified: true,
  photo: null,
};
export const LAIA = {
  accountId: '01900000-0000-7000-8000-000000000002',
  username: 'laiagiro',
  displayName: 'Laia Giró',
  verified: false,
  photo: null,
};
export const POST_ID = '01900000-0000-7000-8000-0000000000b1';
export const photo = (id: string, width = 1080, height = 1080): Media => ({
  id,
  kind: 'foto',
  width,
  height,
  durationMs: null,
  subtitles: [],
  overlay: null,
});

export const post = (change: Partial<Post> = {}): Post => ({
  id: POST_ID,
  author: JORDI,
  collaborators: [],
  media: [photo('01900000-0000-7000-8000-0000000000c1')],
  caption: 'Atardecer desde la #SeuVella con @laiagiro',
  location: 'Seu Vella, Lleida',
  aiGenerated: false,
  lumenTag: null,
  hideLikes: false,
  reel: false,
  music: null,
  createdAt: new Date(Date.now() - 12 * 60_000).toISOString(),
  likes: 128,
  comments: 0,
  liked: false,
  saved: false,
  reposted: false,
  archived: false,
  own: false,
  ...change,
});
export const page = (posts: Post[]) => ({ posts, next: null });
