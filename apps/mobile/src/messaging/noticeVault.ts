import type { AttachmentType } from '@lumen/contracts';
import { recordKey } from '@lumen/crypto/engine';
import { i18n } from '@/shell/i18n';
import { noticesSayWho } from '@/shell/awayNotices';
import { noticeCollector } from '../../modules/lumen-notices';
import { nameOf, type MessagingRuntime } from './runtime';
import { chatFinder, chatKey, COUNTED_MODES, type MessagingStore } from './store';

/** El registro de la sesión en uso con un dispositivo (`recordKey.session`). */
const SESSION = /^session:([^/.]+)\.(\d+)$/;

/** Lo que lee `notice.rs`, en el núcleo de cifrado, para abrir un aviso sin la app. */
interface NoticeVault {
  me: string;
  /** Por dispositivo (`cuenta.dispositivo`): la sesión que se usa y la anterior. */
  sessions: Record<string, string[]>;
  chats: Record<string, NoticeChat>;
  texts: {
    attachment: Record<AttachmentType, string>;
    viewOnce: Partial<Record<AttachmentType, string>>;
    contact: string;
    call: string;
    videoCall: string;
  };
}
interface NoticeChat {
  title: string;
  href: string;
  /** En un grupo, el nombre de cada miembro, si se sabe. */
  members?: Record<string, string | null>;
}

const texts = (): NoticeVault['texts'] => {
  const { t } = i18n;
  const image = t('messages.photo');
  const video = t('messages.video');
  const once = (type: string) => t('messages.viewOnceLabel', { type });
  return {
    attachment: { image, video, voice: t('messages.voice'), file: t('messages.document') },
    viewOnce: { image: once(image), video: once(video) },
    contact: t('messages.contactPreview', { name: '{name}' }),
    call: t('calls.incomingCall'),
    videoCall: t('calls.incomingVideo'),
  };
};

/**
 * Los chats cuyos avisos pueden decir quién escribe y qué (D-298): ni los ocultos, ni las solicitudes,
 * ni los de Citas. De las sesiones, solo las de esa gente: con ellas se lee lo que llega, y la cuenta y
 * los mensajes no salen de su base.
 */
export async function noticeVault(
  runtime: Pick<MessagingRuntime, 'accountId' | 'conversations'>,
  store: Pick<MessagingStore, 'listChats' | 'listGroups' | 'listPeople' | 'loadRecords'>,
): Promise<NoticeVault> {
  const settings = chatFinder(await store.listChats());
  const groups = new Map((await store.listGroups()).map((group) => [group.id, group]));
  const names = new Map(
    (await store.listPeople()).map(({ profile }) => [profile.accountId, nameOf(profile)]),
  );
  const chats: NoticeVault['chats'] = {};
  const people = new Set<string>();
  for (const mode of COUNTED_MODES) {
    for (const { peerId, title } of await runtime.conversations(mode)) {
      const group = groups.get(peerId);
      if (!title || settings(mode, peerId)?.hidden || group?.left) continue;
      const ids = group ? group.members.map(({ accountId }) => accountId) : [peerId];
      for (const id of ids) people.add(id);
      chats[chatKey({ peerId, mode })] = {
        title,
        href: `/mensajes/${peerId}?modo=${mode}`,
        ...(group && {
          members: Object.fromEntries(ids.map((id) => [id, names.get(id) ?? null])),
        }),
      };
    }
  }
  const records = await store.loadRecords();
  const sessions: NoticeVault['sessions'] = {};
  for (const key of Object.keys(records)) {
    const [, name, device] = SESSION.exec(key) ?? [];
    if (!name || !people.has(name)) continue;
    const address = { name, deviceId: Number(device) };
    const kept = [records[key], records[recordKey.previousSession(address)]];
    sessions[`${name}.${device}`] = kept.filter((session) => session !== undefined);
  }
  return { me: runtime.accountId, sessions, chats, texts: texts() };
}

/** Deja la copia a la extensión de avisos, si puede y la persona quiere. */
export async function leaveNoticeVault(
  runtime: MessagingRuntime,
  store: MessagingStore,
): Promise<void> {
  if (!noticesSayWho()) return;
  const vault = JSON.stringify(await noticeVault(runtime, store));
  // Se ha apagado o ha salido de la cuenta mientras se preparaba.
  if (noticesSayWho()) await noticeCollector()?.keepVault(vault);
}
