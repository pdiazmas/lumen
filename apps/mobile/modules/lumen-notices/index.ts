import { requireOptionalNativeModule } from 'expo-modules-core';

/** Lo que exporta el módulo nativo (LumenNoticesModule.swift). */
interface NoticeCollector {
  /** De quién es el buzón abierto, o null. */
  owner(): string | null;
  /** Cuándo contestó el servidor por última vez, en milisegundos. */
  checkedAt(): number | null;
  open(url: string, key: string, owner: string): void;
  close(): void;
}

/** El iPhone que recoge sus avisos con la app cerrada (D-293). Null fuera del iPhone. */
export const noticeCollector = () => requireOptionalNativeModule<NoticeCollector>('LumenNotices');
