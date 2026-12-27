import { VIEW_DWELL_MAX_MS, type PostView } from '@lumen/contracts';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';
import { AppState } from 'react-native';
import { postsApi } from './api';

/** Se manda por lotes: una petición cada pocas publicaciones, no una por cada una. */
const FLUSH_AT = 5;

/**
 * Apunta cuánto se mira cada publicación del feed a pantalla completa (SOC-11) para que «Para ti»
 * aprenda de ello. Si no llega al servidor no pasa nada: solo se pierde esa pista.
 */
export function useViewTracker() {
  const current = useRef<{ postId: string; since: number; completed: boolean } | null>(null);
  const last = useRef<string | null>(null);
  const queue = useRef<PostView[]>([]);

  const flush = useCallback(() => {
    const views = queue.current.splice(0);
    if (views.length) void postsApi.views(views).catch(() => undefined);
  }, []);

  const close = useCallback(() => {
    const view = current.current;
    current.current = null;
    if (!view) return;
    queue.current.push({
      postId: view.postId,
      dwellMs: Math.min(Date.now() - view.since, VIEW_DWELL_MAX_MS),
      completed: view.completed,
    });
    if (queue.current.length >= FLUSH_AT) flush();
  }, [flush]);

  /** La publicación que está a la vista ahora; `null` si es un anuncio, que no enseña gustos. */
  const show = useCallback(
    (postId: string | null) => {
      last.current = postId;
      if (postId && current.current?.postId === postId) return;
      close();
      if (postId) current.current = { postId, since: Date.now(), completed: false };
    },
    [close],
  );

  /** El vídeo de esa publicación se ha visto hasta el final. */
  const completed = useCallback((postId: string) => {
    if (current.current?.postId === postId) current.current.completed = true;
  }, []);

  // Al salir de la pantalla deja de contar y manda lo pendiente; al volver, sigue con la misma.
  useFocusEffect(
    useCallback(() => {
      const resume = () => last.current && show(last.current);
      const stop = () => {
        close();
        flush();
      };
      resume();
      // Con la app en segundo plano nadie está mirando.
      const app = AppState.addEventListener('change', (state) =>
        state === 'active' ? resume() : stop(),
      );
      return () => {
        app.remove();
        stop();
      };
    }, [show, close, flush]),
  );

  return { show, completed };
}
