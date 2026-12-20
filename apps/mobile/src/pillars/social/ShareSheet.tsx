import type { Post, SocialPerson } from '@lumen/contracts';
import { Avatar, Button, ListItem, Sheet, Text, TextField, space } from '@lumen/ui';
import * as Clipboard from 'expo-clipboard';
import * as Linking from 'expo-linking';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { useMessaging } from '@/messaging/state';
import { useSession } from '@/state/session';
import { socialApi } from './api';
import { nameOf } from './ProfileHeader';

export const postLink = (postId: string) => Linking.createURL(`social/publicacion/${postId}`);

/**
 * Compartir (m-soc-compartir): enviar el enlace por el chat cifrado a quien sigues, copiarlo o
 * guardar en una colección. Solo viaja el enlace; quien lo abre necesita poder ver la publicación.
 */
export function ShareSheet({
  post,
  onClose,
  onSaveTo,
}: {
  post: Post;
  onClose: () => void;
  onSaveTo: () => void;
}) {
  const { t } = useTranslation();
  const me = useSession((s) => s.account?.id ?? '');
  const runtime = useMessaging((s) => s.runtime);
  const load = useCallback(() => socialApi.people(me, 'seguidos'), [me]);
  const { data } = useResource(load);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const link = postLink(post.id);
  const send = useAction(
    useCallback(async () => {
      if (!runtime) return;
      for (const peerId of selected) await runtime.sendText(peerId, 'social', link);
      setNotice(t('social.sentTo', { count: selected.length }));
      setSelected([]);
    }, [runtime, selected, link, t]),
  );
  const q = query.trim().toLowerCase().replace(/^@/, '');
  const people = (data?.people ?? []).filter(
    (p: SocialPerson) => p.username.includes(q) || (p.displayName ?? '').toLowerCase().includes(q),
  );
  const toggle = (id: string) =>
    setSelected((current) =>
      current.includes(id) ? current.filter((x) => x !== id) : [...current, id],
    );
  return (
    <Sheet visible title={t('social.share')} onClose={onClose}>
      <View style={{ gap: space[3] }}>
        <TextField
          label={t('social.searchPeople')}
          value={query}
          onChangeText={setQuery}
          autoCapitalize="none"
        />
        <ScrollView horizontal contentContainerStyle={{ gap: space[3] }}>
          {people.map((p) => (
            <Pressable
              key={p.accountId}
              accessibilityRole="checkbox"
              accessibilityLabel={nameOf(p)}
              accessibilityState={{ checked: selected.includes(p.accountId) }}
              onPress={() => toggle(p.accountId)}
              style={{ alignItems: 'center', gap: space[1], width: 64 }}
            >
              <Avatar name={nameOf(p)} story={selected.includes(p.accountId)} />
              <Text variant="bodySm" numberOfLines={1}>
                {p.displayName?.split(' ')[0] ?? p.username}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
        <View>
          <ListItem
            icon="enlace"
            title={t('social.copyLink')}
            onPress={() => {
              void Clipboard.setStringAsync(link);
              setNotice(t('social.linkCopied'));
            }}
          />
          <ListItem icon="guardar" title={t('social.saveTo')} last onPress={onSaveTo} />
        </View>
        {notice ? (
          <Text tone="inkMuted" accessibilityLiveRegion="polite">
            {notice}
          </Text>
        ) : null}
        {runtime ? null : <Text tone="inkMuted">{t('social.chatUnavailable')}</Text>}
        <Button
          label={t('social.send')}
          block
          disabled={!runtime || !selected.length}
          loading={send.busy}
          onPress={() => void send.run()}
        />
      </View>
    </Sheet>
  );
}
