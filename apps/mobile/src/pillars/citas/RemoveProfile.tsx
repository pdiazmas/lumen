import { Button } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { citasApi } from './api';

/** Borrar el perfil de Citas, con su confirmación. También se puede con el perfil retirado. */
export function RemoveProfile({
  pausable,
  onRemoved,
}: {
  /** Aún puede pausarlo, que conserva los matches: se dice antes de borrar. */
  pausable?: boolean;
  onRemoved: () => void;
}) {
  const { t } = useTranslation();
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <Button
        label={t('citas.removeProfile')}
        variant="danger"
        block
        onPress={() => setConfirming(true)}
      />
      {confirming ? (
        <ConfirmSheet
          title={t('citas.removeProfile')}
          text={[pausable && t('citas.pauseInstead'), t('citas.removeProfileText')]
            .filter(Boolean)
            .join(' ')}
          danger
          onConfirm={async () => {
            await citasApi.removeProfile();
            setConfirming(false);
            onRemoved();
          }}
          onClose={() => setConfirming(false)}
        />
      ) : null}
    </>
  );
}
