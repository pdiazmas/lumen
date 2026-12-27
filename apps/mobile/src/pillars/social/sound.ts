import { create } from 'zustand';

/** En el feed los vídeos empiezan callados; en Reels e historias, con sonido. */
type Place = 'feed' | 'reels';

/** Si se oyen los vídeos de cada sitio: se elige en uno y vale para los siguientes. */
const useSound = create<Record<Place, boolean>>(() => ({ feed: false, reels: true }));

export function useVideoSound(place: Place) {
  const on = useSound((s) => s[place]);
  return { on, toggle: () => useSound.setState({ [place]: !on }) };
}
