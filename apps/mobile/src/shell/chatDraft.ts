/**
 * Texto que otra pantalla deja preparado para un chat (CIT-25): el chat lo recoge al volver a
 * primer plano y lo pone en el campo, sin enviarlo. Vive solo en memoria y se entrega una vez.
 */
let pending: { peerId: string; text: string } | null = null;

export function offerChatDraft(peerId: string, text: string): void {
  pending = { peerId, text };
}

/** El borrador pendiente para ese chat, si lo hay; al recogerlo deja de estar. */
export function takeChatDraft(peerId: string): string | null {
  if (pending?.peerId !== peerId) return null;
  const { text } = pending;
  pending = null;
  return text;
}
