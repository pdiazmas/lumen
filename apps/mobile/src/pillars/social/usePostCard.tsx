import type { Post } from '@lumen/contracts';
import { SheetGroup } from '@lumen/ui';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { haptic } from '@/shell/haptics';
import { postsApi } from './api';
import { CollectionSheet } from './CollectionSheet';
import { LikersSheet } from './LikersSheet';
import { PostMenu } from './PostMenu';
import { ShareSheet } from './ShareSheet';

type Sheet = 'share' | 'collection' | 'menu' | 'likers' | null;

/** Estado de una publicación en pantalla: me gusta, guardado y las hojas de compartir y más. */
export function usePostCard(initial: Post, onRemoved?: () => void) {
  const [post, setPost] = useState(initial);
  useEffect(() => setPost(initial), [initial]);
  const [sheet, setSheet] = useState<Sheet>(null);
  const open = () => router.push({ pathname: '/social/publicacion/[id]', params: { id: post.id } });
  const [failed, setFailed] = useState(false);
  // Con toques seguidos hay varias peticiones a la vez: manda la última, no la que llega después.
  const latest = useRef({ like: 0, save: 0 });
  /** Lo último que dijo el servidor: ahí se vuelve si falla, no a lo que puso otro toque sin red. */
  const confirmed = useRef({ liked: initial.liked, likes: initial.likes });
  useEffect(() => {
    confirmed.current = { liked: initial.liked, likes: initial.likes };
  }, [initial]);
  /** El corazón cambia al instante; si el servidor no lo acepta, vuelve a como estaba. */
  const like = async () => {
    const { liked, likes } = post;
    const turn = ++latest.current.like;
    if (!liked) haptic.tap();
    setFailed(false);
    setPost((p) => ({
      ...p,
      liked: !liked,
      likes: likes === null ? null : Math.max(0, likes + (liked ? -1 : 1)),
    }));
    try {
      const result = await postsApi.like(post.id, !liked);
      confirmed.current = result;
      if (turn === latest.current.like) setPost((p) => ({ ...p, ...result }));
    } catch {
      if (turn !== latest.current.like) return;
      setPost((p) => ({ ...p, ...confirmed.current }));
      setFailed(true);
    }
  };
  /** Quitar de guardados es al momento; guardar pregunta dónde. */
  const toggleSave = async () => {
    if (!post.saved) return setSheet('collection');
    const turn = ++latest.current.save;
    setFailed(false);
    setPost((p) => ({ ...p, saved: false }));
    try {
      await postsApi.unsave(post.id);
    } catch {
      if (turn !== latest.current.save) return;
      setPost((p) => ({ ...p, saved: true }));
      setFailed(true);
    }
  };
  const close = () => setSheet(null);
  const sheets = (
    <SheetGroup>
      {sheet === 'share' ? (
        <ShareSheet
          post={post}
          onClose={close}
          onSaveTo={() => setSheet('collection')}
          onReposted={(reposted) => setPost((p) => ({ ...p, reposted }))}
        />
      ) : null}
      {sheet === 'collection' ? (
        <CollectionSheet
          postId={post.id}
          onClose={close}
          onSaved={() => {
            latest.current.save += 1;
            setPost((p) => ({ ...p, saved: true }));
          }}
        />
      ) : null}
      {sheet === 'likers' ? <LikersSheet postId={post.id} onClose={close} /> : null}
      {sheet === 'menu' ? (
        <PostMenu
          post={post}
          onClose={close}
          onShare={() => setSheet('share')}
          onSaveTo={() => setSheet('collection')}
          onRemoved={onRemoved}
        />
      ) : null}
    </SheetGroup>
  );
  return { post, open, like, toggleSave, failed, sheet, setSheet, sheets };
}

export type PostCardState = ReturnType<typeof usePostCard>;
