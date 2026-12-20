import { LIKE_COMMENT_MAX, type DatingProfile, type LikedItem } from '@lumen/contracts';
import { Button, Sheet, Text, TextField, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { AnswerCard } from './ProfileView';
import type { LikeChoice } from './useDiscover';

/**
 * Me gusta con mensaje (m-cit-like-comentario): la respuesta que gusta, un comentario opcional y
 * enviarlo como me gusta o como like destacado, con los que quedan esta semana (CIT-06, CIT-07).
 */
export function LikeSheet({
  target,
  item,
  superlikesLeft,
  onClose,
  onSend,
}: {
  target: DatingProfile;
  /** undefined: hoja cerrada; null: me gusta al perfil entero. */
  item: LikedItem | null | undefined;
  superlikesLeft: number;
  onClose: () => void;
  onSend: (choice: LikeChoice) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [comment, setComment] = useState('');
  const send = useAction(async (superlike: boolean) => {
    await onSend({ item: item ?? null, comment: comment.trim() || null, superlike });
    setComment('');
  });
  const answer =
    item?.kind === 'respuesta' ? target.answers.find((a) => a.prompt === item.prompt) : undefined;
  return (
    <Sheet visible={item !== undefined} title={t('citas.likeSheetTitle')} onClose={onClose}>
      {answer ? <AnswerCard answer={answer} /> : null}
      <TextField
        label={t('citas.likeMessage')}
        value={comment}
        onChangeText={setComment}
        maxLength={LIKE_COMMENT_MAX}
        multiline
      />
      <View style={{ gap: space[2] }}>
        <Button
          label={t('citas.sendLike')}
          block
          loading={send.busy}
          onPress={() => void send.run(false)}
        />
        <Button
          label={t('citas.sendSuperlike')}
          variant="secondary"
          block
          disabled={superlikesLeft === 0 || send.busy}
          onPress={() => void send.run(true)}
        />
        <Text variant="bodySm" tone="inkMuted" align="center">
          {superlikesLeft > 0
            ? t('citas.superlikesLeft', { count: superlikesLeft })
            : t('citas.superlikesNone')}
        </Text>
        {send.error ? (
          <Text variant="bodySm" tone="danger" accessibilityRole="alert">
            {send.error}
          </Text>
        ) : null}
      </View>
    </Sheet>
  );
}
