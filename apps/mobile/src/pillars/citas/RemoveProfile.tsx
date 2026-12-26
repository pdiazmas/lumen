import { Button } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { citasApi } from './api';

/** Borrar el perfil de Citas, con su confirmación. También se puede con el perfil retirado. */
export function RemoveProfile({ onRemoved }: { onRemoved: () => void }) {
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
          text={t('citas.removeProfileText')}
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
