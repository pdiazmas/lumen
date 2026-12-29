import { requireOptionalNativeModule } from 'expo-modules-core';

/** Lo que exporta el módulo nativo (LumenNoticesModule.swift). */
interface NoticeCollector {
  /** De quién es el buzón abierto, o null. */
  owner(): string | null;
  /** Cuándo contestó el servidor por última vez, en milisegundos. */
  checkedAt(): number | null;
  open(url: string, key: string, owner: string): void;
  close(): void;
  /** Si los avisos de Apple pueden decir quién escribe y qué: solo con la cuenta de Apple (D-295). */
  canPreview(): boolean;
  /** La clave de este móvil para lo que enseñan esos avisos. */
  previewKey(): string;
  /** Deja a la extensión de avisos lo que necesita para abrirlos. */
  keepVault(json: string): Promise<void>;
  dropVault(): void;
}

/** El iPhone que recoge sus avisos con la app cerrada (D-293). Null fuera del iPhone. */
export const noticeCollector = () => requireOptionalNativeModule<NoticeCollector>('LumenNotices');
