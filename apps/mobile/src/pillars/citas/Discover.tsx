import type { DatingProfile, DatingVisibility, LikedItem } from '@lumen/contracts';
import { Button, EmptyState, IconButton, SecurityAlert, Toast, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { SwipeCard } from '@/shell/SwipeCard';
import { citasApi } from './api';
import { activeDate } from './datePlan';
import { DatingReportSheet } from './DatingReportSheet';
import { LikeSheet } from './LikeSheet';
import { nameOf, ProfileView } from './ProfileView';
import { useDiscover, type LikeChoice } from './useDiscover';

/** Pasar, like destacado y me gusta, al pie del perfil (lx-foot de m-cit-descubrir). */
function Decision({
  target,
  onPass,
  onLike,
  onSuperlike,
}: {
  target: DatingProfile;
  onPass: () => void;
  onLike: () => void;
  onSuperlike: () => void;
}) {
  const { t } = useTranslation();
  const name = nameOf(target);
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'center', gap: space[6] }}>
      <IconButton icon="cerrar" label={t('citas.pass', { name })} onPress={onPass} />
      <IconButton icon="estrella" label={t('citas.superlike', { name })} onPress={onSuperlike} />
      <IconButton icon="me-gusta" label={t('citas.like', { name })} filled onPress={onLike} />
    </View>
  );
}

/** Descubrir (m-cit-descubrir, m-cit-perfil-ajeno): un perfil cada vez, entero, para decidir (CIT-05). */
export function Discover({
  visibility,
  onResume,
}: {
  visibility: DatingVisibility;
  onResume: () => void;
}) {
  const { paused } = visibility;
  const { t } = useTranslation();
  const discover = useDiscover();
  const [liking, setLiking] = useState<LikedItem | null | undefined>(undefined);
  const [reporting, setReporting] = useState(false);
  const { data: date } = useFocusedResource(activeDate);
  const target = discover.card?.profile;
  const like = async (profile: DatingProfile, choice: LikeChoice) => {
    if (await discover.like(profile, choice)) router.push(`/citas/match/${profile.accountId}`);
  };
  /** Quitar la pausa: incógnito se queda como estaba. */
  const resume = useAction(async () => {
    await citasApi.setVisibility({ ...visibility, paused: false });
    onResume();
  });
  const quick = useAction(async (action: 'like' | 'pass') => {
    if (!target) return;
    if (action === 'pass') await discover.pass(target);
    else await like(target, { item: null, comment: null, superlike: false });
  });

  return (
    <Screen
      resetKey={target?.accountId}
      header={
        <ScreenHeader
          big
          title={t('nav.citas')}
          actions={
            <>
              <IconButton
                icon="chat"
                label={t('citas.matchesTitle')}
                onPress={() => router.push('/citas/matches')}
              />
              <IconButton
                icon="perfil"
                label={t('citas.seeYou')}
                onPress={() => router.push('/citas/mi-perfil')}
              />
              <IconButton
                icon="ajustes"
                label={t('citas.settings')}
                onPress={() => router.push('/citas/ajustes')}
              />
            </>
          }
        />
      }
      footer={
        target ? (
          <Decision
            target={target}
            onPass={() => void quick.run('pass')}
            onLike={() => void quick.run('like')}
            onSuperlike={() => setLiking(null)}
          />
        ) : undefined
      }
    >
      {date ? (
        <SecurityAlert
          tone="success"
          title={t('citas.dateInProgress')}
          text={t('citas.dateShared', { contact: date.contactName })}
          actions={
            <Button
              label={t('citas.open')}
              variant="solid"
              small
              onPress={() => router.push('/citas/cita-en-curso')}
            />
          }
        />
      ) : null}
      {quick.error ? <Toast message={quick.error} /> : null}
      {target ? (
        <>
          <SwipeCard
            resetKey={target.accountId}
            onLeft={() => void quick.run('pass')}
            onRight={() => void quick.run('like')}
          >
            <ProfileView
              profile={target}
              distanceKm={discover.card?.distanceKm}
              onLikeAnswer={(prompt) => setLiking({ kind: 'respuesta', prompt })}
            />
          </SwipeCard>
          <Button
            label={t('citas.report', { name: nameOf(target) })}
            variant="ghost"
            small
            onPress={() => setReporting(true)}
          />
          {reporting ? (
            <DatingReportSheet
              target={target}
              onClose={() => setReporting(false)}
              onDone={() => {
                setReporting(false);
                discover.dismiss(target);
              }}
            />
          ) : null}
          <LikeSheet
            target={target}
            item={liking}
            superlikesLeft={discover.superlikesLeft}
            onClose={() => setLiking(undefined)}
            onSend={async (choice) => {
              await like(target, choice);
              setLiking(undefined);
            }}
          />
        </>
      ) : null}
      {paused ? (
        <>
          <EmptyState icon="ocultar" title={t('citas.pausedTitle')} text={t('citas.pausedText')} />
          <Button
            label={t('citas.unpause')}
            variant="solid"
            block
            loading={resume.busy}
            onPress={() => void resume.run()}
          />
        </>
      ) : null}
      {discover.loaded && !target && !paused ? (
        <>
          <EmptyState icon="citas" title={t('citas.emptyTitle')} text={t('citas.emptyText')} />
          <Button
            label={t('citas.changePreferences')}
            variant="secondary"
            block
            onPress={() => router.push('/citas/preferencias')}
          />
        </>
      ) : null}
      {!discover.loaded && discover.failed ? (
        <EmptyState icon="sin-conexion" title={t('citas.loadFailed')} />
      ) : null}
    </Screen>
  );
}
