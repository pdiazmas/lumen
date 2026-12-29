import {
  contactDetailIn,
  LIKE_COMMENT_MAX,
  type DatingProfile,
  type LikedItem,
} from '@lumen/contracts';
import { Button, Sheet, Text, TextField, radius, space, StatusText } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { OffensiveWarning } from '@/features/messaging/OffensiveWarning';
import { isOffensive } from '@/messaging/offensive';
import { CitasPhoto } from './CitasMedia';
import { AnswerCard, nameOf } from './ProfileView';
import type { LikeChoice } from './useDiscover';
import { hasPlans } from '@/pillars/registry';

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
  /** null al contestar a quien ya te ha dado like: un destacado no aportaría nada. */
  superlikesLeft: number | null;
  onClose: () => void;
  onSend: (choice: LikeChoice) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [comment, setComment] = useState('');
  /** Lo que se iba a enviar cuando se avisó de que el mensaje puede ofender. */
  const [warned, setWarned] = useState<{ superlike: boolean } | null>(null);
  const send = useAction(async (as: { superlike: boolean }) => {
    await onSend({ item, comment: comment.trim() || null, ...as });
    setComment('');
    setWarned(null);
  });
  const check = (as: { superlike: boolean }) =>
    isOffensive(comment) ? setWarned(as) : void send.run(as);
  const found = contactDetailIn(comment);
  const answer =
    item?.kind === 'respuesta' ? target.answers.find((a) => a.prompt === item.prompt) : undefined;
  const name = nameOf(target);
  const simple = (
    <Button
      key="simple"
      label={t('citas.sendLike')}
      variant={superlike ? 'secondary' : 'primary'}
      block
      loading={send.busy && !superlike}
      disabled={!!found || send.busy}
      onPress={() => check({ superlike: false })}
    />
  );
  const standout = (
    <Button
      key="standout"
      label={t('citas.sendSuperlike')}
      variant={superlike ? 'primary' : 'secondary'}
      block
      loading={send.busy && superlike}
      disabled={!!found || superlikesLeft === 0 || send.busy}
      onPress={() => check({ superlike: true })}
    />
  );
  return (
    <Sheet
      visible={visible}
      title={t(superlike ? 'citas.superlike' : 'citas.likeSheetTitle', { name })}
      onClose={onClose}
    >
      {answer ? <AnswerCard answer={answer} brief /> : null}
      {item?.kind === 'foto' ? (
        <CitasPhoto
          id={item.mediaId}
          label={t('citas.photoOf', {
            n: target.photos.indexOf(item.mediaId) + 1,
            total: target.photos.length,
            name,
          })}
          style={{ width: 96, aspectRatio: 1, borderRadius: radius.md }}
        />
      ) : null}
      <TextField
        label={t('citas.likeMessage')}
        help={t('citas.likeMessageHelp')}
        value={comment}
        onChangeText={(text) => {
          setComment(text);
          setWarned(null);
        }}
        maxLength={LIKE_COMMENT_MAX}
        multiline
      />
      <StatusText message={found ? t('citas.noContactLike', { found }) : null} />
      <View style={{ gap: space[2] }}>
        {warned ? (
          <OffensiveWarning onEdit={() => setWarned(null)} onSend={() => void send.run(warned)} />
        ) : superlikesLeft === null ? (
          simple
        ) : superlike ? (
          [standout, simple]
        ) : (
          [simple, standout]
        )}
        {superlikesLeft === null ? null : (
          <>
            <Text variant="bodySm" tone="inkMuted" align="center">
              {t(hasPlans() ? 'citas.likeSeen' : 'citas.likeSeenByAll')}
            </Text>
            <Text variant="bodySm" tone="inkMuted" align="center">
              {superlikesLeft > 0
                ? t('citas.superlikesLeft', { count: superlikesLeft })
                : t('citas.superlikesNone')}
            </Text>
          </>
        )}
        <StatusText message={send.error} />
      </View>
    </Sheet>
  );
}
