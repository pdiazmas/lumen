import type { FollowState } from '@lumen/contracts';
import { Button } from '@lumen/ui';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { useNotedAction } from '@/shell/FailureNote';
import { socialApi } from './api';

const LABELS: Record<FollowState, string> = {
  none: 'social.follow',
  requested: 'social.requested',
  following: 'social.followingButton',
};

/**
 * Seguir, retirar la solicitud o dejar de seguir (SOC-02). `primary` solo en el perfil ajeno:
 * es su acción ámbar; en las listas va en gris.
 */
export function FollowButton({
  accountId,
  state,
  followsYou = false,
  primary = false,
  block = false,
  small,
  name,
  isPrivate,
  onChange,
}: {
  accountId: string;
  state: FollowState;
  followsYou?: boolean;
  primary?: boolean;
  block?: boolean;
  /** Botón bajo aunque sea el principal (fila de acciones del perfil). */
  small?: boolean;
  /** A quién: en una lista, «Seguir» a secas no dice de qué fila es. */
  name?: string;
  /** Cuenta privada: dejar de seguirla obliga a pedir permiso otra vez, así que se confirma. */
  isPrivate?: boolean;
  onChange?: (state: FollowState) => void;
}) {
  const { t } = useTranslation();
  const [current, setCurrent] = useState(state);
  useEffect(() => setCurrent(state), [state]);
  const [leaving, setLeaving] = useState(false);
  const toggle = useNotedAction(async () => {
    let next: FollowState = 'none';
    if (current === 'none') next = await socialApi.follow(accountId);
    else await socialApi.unfollow(accountId);
    setCurrent(next);
    onChange?.(next);
  });
  const label = current === 'none' && followsYou ? 'social.followBack' : LABELS[current];
  const press = () => (isPrivate && current === 'following' ? setLeaving(true) : void toggle.run());
  return (
    <>
      <Button
        label={t(label)}
        accessibilityLabel={name ? `${t(label)}, ${name}` : undefined}
        variant={current === 'none' && primary ? 'primary' : 'secondary'}
        small={small ?? !primary}
        block={block}
        loading={toggle.busy}
        onPress={toggle.busy ? undefined : press}
      />
      {leaving ? (
        <ConfirmSheet
          title={t('social.unfollow')}
          text={t('social.unfollowPrivateText')}
          onConfirm={async () => {
            setLeaving(false);
            await toggle.run();
          }}
          onClose={() => setLeaving(false)}
        />
      ) : null}
    </>
  );
}
