import type { DatingProfile } from '@lumen/contracts';
import { Button, ListItem, Sheet } from '@lumen/ui';
import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { blockAccount } from '@/messaging/blockAccount';
import { useMessaging } from '@/messaging/state';
import { offerChatDraft } from '@/shell/chatDraft';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { citasApi } from './api';
import { forgetMatch } from './chatRules';
import { DatingReportSheet } from './DatingReportSheet';
import { openDatingChat } from './openDatingChat';
import { nameOf } from './ProfileView';

type Step = 'unmatch' | 'block' | 'report';

/**
 * Opciones de un match (m-cit-deshacer-match): seguridad en la cita (CIT-23), deshacerlo (CIT-38),
 * bloquear en todo LUMEN o denunciar (CIT-24) y consejos. Deshacer, bloquear y denunciar borran el
 * chat de Citas en este móvil; el de la otra persona lo borra al dejar de haber match.
 */
export function MatchOptions({
  target,
  talking,
  onClose,
  onDone,
}: {
  target: DatingProfile;
  /** Si ya hay conversación: sin ella no hay de qué despedirse. */
  talking: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const runtime = useMessaging((s) => s.runtime);
  const [step, setStep] = useState<Step | null>(null);
  const name = nameOf(target);
  const leave = async (action: 'unmatch' | 'block') => {
    if (action === 'unmatch') await citasApi.unmatch(target.accountId);
    else await blockAccount(target.accountId);
    forgetMatch(target.accountId);
    await runtime?.forget('dating', target.accountId);
    onDone();
  };
  const go = (path: Href) => {
    onClose();
    router.push(path);
  };
  if (step === 'report') {
    return <DatingReportSheet target={target} onClose={() => setStep(null)} onDone={onDone} />;
  }
  if (step) {
    return (
      <ConfirmSheet
        title={t(`citas.${step}Title`, { name })}
        text={t(`citas.${step}Text`, { name })}
        onConfirm={() => leave(step)}
        onClose={() => setStep(null)}
      />
    );
  }
  return (
    <Sheet visible title={t('citas.options')} onClose={onClose}>
      <View>
        <ListItem
          title={t('citas.dateSafety')}
          subtitle={t('citas.dateSafetyHint')}
          chevron
          onPress={() => go(`/citas/cita/${target.accountId}`)}
        />
        {talking ? (
          <ListItem
            title={t('citas.farewell')}
            subtitle={t('citas.farewellHint')}
            onPress={() => {
              offerChatDraft(target.accountId, t('citas.farewellMessage'));
              onClose();
              openDatingChat(target.accountId);
            }}
          />
        ) : null}
        <ListItem
          title={t('citas.unmatch')}
          subtitle={t('citas.unmatchHint')}
          onPress={() => setStep('unmatch')}
        />
        <ListItem
          title={t('citas.block')}
          subtitle={t('citas.blockHint')}
          onPress={() => setStep('block')}
        />
        <ListItem
          title={t('citas.report', { name })}
          subtitle={t('citas.reportReview')}
          onPress={() => setStep('report')}
        />
        <ListItem title={t('citas.tips')} chevron last onPress={() => go('/citas/consejos')} />
      </View>
      <Button label={t('common.cancel')} variant="secondary" block onPress={onClose} />
    </Sheet>
  );
}
