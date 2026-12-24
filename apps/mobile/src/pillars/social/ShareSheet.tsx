import { REPOST_NOTE_MAX, type Post } from '@lumen/contracts';
import { Button, Sheet, Text, TextField, space } from '@lumen/ui';
import * as Clipboard from 'expo-clipboard';
import * as Linking from 'expo-linking';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useMessaging } from '@/messaging/state';
import { ErrorText } from '@/shell/ErrorText';
import { discoveryApi } from './api';
import { PeoplePicker } from './PeoplePicker';

export const postLink = (postId: string) => Linking.createURL(`social/publicacion/${postId}`);

/** Repostear con una nota (SOC-14): sale en tu perfil con crédito al autor. */
function RepostSheet({
  post,
  onClose,
  onReposted,
}: {
  post: Post;
  onClose: () => void;
  onReposted: (reposted: boolean) => void;
}) {
  const { t } = useTranslation();
  const [note, setNote] = useState('');
  const change = useAction(async (reposted: boolean) => {
    await (reposted
      ? discoveryApi.repost(post.id, note.trim() || null)
      : discoveryApi.unrepost(post.id));
    onReposted(reposted);
    onClose();
  });
  return (
    <Sheet visible title={t('social.repostTitle')} onClose={onClose}>
      <View style={{ gap: space[3] }}>
        {post.reposted ? null : (
          <TextField
            label={t('social.repostNote')}
            value={note}
            onChangeText={setNote}
            maxLength={REPOST_NOTE_MAX}
          />
        )}
        {change.error ? <ErrorText>{t('social.repostFailed')}</ErrorText> : null}
        <Button
          label={t(post.reposted ? 'social.unrepost' : 'social.repost')}
          variant={post.reposted ? 'secondary' : 'solid'}
          block
          loading={change.busy}
          onPress={() => void change.run(!post.reposted)}
        />
      </View>
    </Sheet>
  );
}

/**
 * Compartir (m-soc-compartir): enviar el enlace por el chat cifrado a quien sigues, repostear con
 * una nota, copiarlo o guardar en una colección. Solo viaja el enlace; quien lo abre necesita
 * poder ver la publicación.
 */
export function ShareSheet({
  post,
  onClose,
  onSaveTo,
  onReposted,
}: {
  post: Post;
  onClose: () => void;
  onSaveTo: () => void;
  onReposted: (reposted: boolean) => void;
}) {
  const { t } = useTranslation();
  const [reposting, setReposting] = useState(false);
  const runtime = useMessaging((s) => s.runtime);
  const [selected, setSelected] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const link = postLink(post.id);
  const send = useAction(
    useCallback(async () => {
      if (!runtime) return;
      setNotice(null);
      for (const peerId of selected) {
        await runtime.sendText(peerId, 'social', link);
        // Si falla con otra persona, al reintentar no le llega dos veces a esta.
        setSelected((left) => left.filter((id) => id !== peerId));
      }
      setNotice(t('social.sentTo', { count: selected.length }));
    }, [runtime, selected, link, t]),
  );
  const copy = useAction(async () => {
    await Clipboard.setStringAsync(link);
    setNotice(t('social.linkCopied'));
  });
  if (reposting) return <RepostSheet post={post} onClose={onClose} onReposted={onReposted} />;
  return (
    <Sheet visible title={t('social.share')} onClose={onClose}>
      <View style={{ gap: space[3] }}>
        <PeoplePicker selected={selected} onChange={setSelected} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          <Button
            label={t('social.copyLink')}
            variant="secondary"
            small
            onPress={() => void copy.run()}
          />
          <Button label={t('social.saveTo')} variant="secondary" small onPress={onSaveTo} />
          {post.own ? null : (
            <Button
              label={t(post.reposted ? 'social.unrepost' : 'social.repostWithNote')}
              variant="secondary"
              small
              onPress={() => setReposting(true)}
            />
          )}
        </View>
        {notice ? (
          <Text tone="inkMuted" accessibilityLiveRegion="polite">
            {notice}
          </Text>
        ) : null}
        {(send.error ?? copy.error) ? <ErrorText>{send.error ?? copy.error}</ErrorText> : null}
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
