import type { DatingProfile } from '@lumen/contracts';
import { Button, ListItem, Sheet } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { safetyApi } from '@/api/safety';
import { useMessaging } from '@/messaging/state';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { citasApi } from './api';
import { forgetMatch } from './matchPolicy';
import { nameOf } from './ProfileView';

type Action = 'unmatch' | 'block';

/**
 * Opciones de un match (m-cit-deshacer-match): deshacerlo (CIT-38) o bloquear en todo LUMEN. Las dos
 * borran el chat de Citas en este móvil; el de la otra persona lo borra al dejar de haber match.
 */
export function MatchOptions({
  target,
  onClose,
  onDone,
}: {
  target: DatingProfile;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const runtime = useMessaging((s) => s.runtime);
  const [confirm, setConfirm] = useState<Action | null>(null);
  const name = nameOf(target);
  const run = async (action: Action) => {
    if (action === 'unmatch') await citasApi.unmatch(target.accountId);
    else await safetyApi.block(target.accountId);
    forgetMatch(target.accountId);
    await runtime?.forget('dating', target.accountId);
    onDone();
  };
  if (confirm) {
    return (
      <ConfirmSheet
        title={t(`citas.${confirm}Title`, { name })}
        text={t(`citas.${confirm}Text`, { name })}
        onConfirm={() => run(confirm)}
        onClose={() => setConfirm(null)}
      />
    );
  }
  return (
    <Sheet visible title={t('citas.options')} onClose={onClose}>
      <View>
        <ListItem
          title={t('citas.unmatch')}
          subtitle={t('citas.unmatchHint')}
          onPress={() => setConfirm('unmatch')}
        />
        <ListItem
          title={t('citas.block')}
          subtitle={t('citas.blockHint')}
          last
          onPress={() => setConfirm('block')}
        />
      </View>
      <Button label={t('common.cancel')} variant="secondary" block onPress={onClose} />
    </Sheet>
  );
}
