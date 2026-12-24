import { LIKE_COMMENT_MAX, type DatingProfile, type LikedItem } from '@lumen/contracts';
import { Button, Sheet, Text, TextField, radius, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { ErrorText } from '@/shell/ErrorText';
import { CitasPhoto } from './CitasMedia';
import { AnswerCard, nameOf } from './ProfileView';
import type { LikeChoice } from './useDiscover';

/** A quién y qué le gusta: se decide al abrir la hoja y no cambia aunque cambie la tarjeta. */
export interface Liking {
  target: DatingProfile;
  /** null: el perfil entero. */
  item: LikedItem | null;
  /** Se ha tocado la estrella: el botón principal es el like destacado. */
  superlike: boolean;
}

/**
 * Me gusta con mensaje (m-cit-like-comentario): la foto o la respuesta que gusta, un comentario
 * opcional y enviarlo como me gusta o como like destacado, con los que quedan (CIT-06, CIT-07). Con
 * `key` por persona: lo escrito para una nunca aparece en la hoja de otra.
 */
export function LikeSheet({
  liking: { target, item, superlike },
  visible,
  superlikesLeft,
  onClose,
  onSend,
}: {
  liking: Liking;
  visible: boolean;
  superlikesLeft: number;
  onClose: () => void;
  onSend: (choice: LikeChoice) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [comment, setComment] = useState('');
  const send = useAction(async (as: { superlike: boolean }) => {
    await onSend({ item, comment: comment.trim() || null, ...as });
    setComment('');
  });
  const answer =
    item?.kind === 'respuesta' ? target.answers.find((a) => a.prompt === item.prompt) : undefined;
  const simple = (
    <Button
      key="simple"
      label={t('citas.sendLike')}
      variant={superlike ? 'secondary' : 'primary'}
      block
      loading={send.busy && !superlike}
      disabled={send.busy}
      onPress={() => void send.run({ superlike: false })}
    />
  );
  const standout = (
    <Button
      key="standout"
      label={t('citas.sendSuperlike')}
      variant={superlike ? 'primary' : 'secondary'}
      block
      loading={send.busy && superlike}
      disabled={superlikesLeft === 0 || send.busy}
      onPress={() => void send.run({ superlike: true })}
    />
  );
  return (
    <Sheet
      visible={visible}
      title={superlike ? t('citas.superlike', { name: nameOf(target) }) : t('citas.likeSheetTitle')}
      onClose={onClose}
    >
      {answer ? <AnswerCard answer={answer} brief /> : null}
      {item?.kind === 'foto' ? (
        <CitasPhoto
          id={item.mediaId}
          style={{ width: 96, aspectRatio: 1, borderRadius: radius.md }}
        />
      ) : null}
      <TextField
        label={t('citas.likeMessage')}
        value={comment}
        onChangeText={setComment}
        maxLength={LIKE_COMMENT_MAX}
        multiline
      />
      <View style={{ gap: space[2] }}>
        {superlike ? [standout, simple] : [simple, standout]}
        <Text variant="bodySm" tone="inkMuted" align="center">
          {superlikesLeft > 0
            ? t('citas.superlikesLeft', { count: superlikesLeft })
            : t('citas.superlikesNone')}
        </Text>
        {send.error ? <ErrorText>{send.error}</ErrorText> : null}
      </View>
    </Sheet>
  );
}
