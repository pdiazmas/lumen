import type { DatingProfile, DatingVisibility } from '@lumen/contracts';
import { Button, EmptyState, IconButton, SecurityAlert, Toast, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { ErrorText } from '@/shell/ErrorText';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { SwipeCard } from '@/shell/SwipeCard';
import { citasApi } from './api';
import { activeDate } from './datePlan';
import { DatingReportSheet } from './DatingReportSheet';
import { Decision } from './Decision';
import { LikeSheet, type Liking } from './LikeSheet';
import { nameOf, ProfileView } from './ProfileView';
import { useDiscover, type LikeChoice } from './useDiscover';

/** Lo que tarda en volver a contar un toque al cambiar de persona: el segundo de un doble toque no. */
const SETTLE_MS = 400;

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
  const [liking, setLiking] = useState<Liking | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  /** A quién se denuncia: se fija al abrir la hoja, aunque la tarjeta cambie. */
  const [reporting, setReporting] = useState<DatingProfile | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { data: date } = useFocusedResource(activeDate);
  const target = discover.card?.profile;
  const targetId = target?.accountId;
  const spoken = target ? t('citas.nameAge', { name: nameOf(target), age: target.age }) : null;
  const previous = useRef<string | undefined>(undefined);
  const changedAt = useRef(0);
  useEffect(() => {
    // La primera persona ya se lee al abrir la pantalla; las siguientes llegan sin mover el foco.
    if (previous.current && targetId) {
      changedAt.current = Date.now();
      if (spoken) AccessibilityInfo.announceForAccessibility(spoken);
    }
    previous.current = targetId;
  }, [targetId, spoken]);
  const open = (next: Liking) => {
    setLiking(next);
    setSheetOpen(true);
  };
  const like = async (profile: DatingProfile, choice: LikeChoice) => {
    const outcome = await discover.like(profile, choice);
    setNotice(outcome === 'gone' ? t('citas.gone', { name: nameOf(profile) }) : null);
    if (outcome === 'match') router.push(`/citas/match/${profile.accountId}`);
  };
  /** Quitar la pausa: incógnito se queda como estaba. */
  const resume = useAction(async () => {
    await citasApi.setVisibility({ ...visibility, paused: false });
    onResume();
    // Los perfiles se pidieron en pausa y llegaron vacíos.
    await discover.reload();
  });
  const quick = useAction(async (action: 'like' | 'pass') => {
    if (!target || Date.now() - changedAt.current < SETTLE_MS) return;
    setNotice(null);
    if (action === 'pass') await discover.pass(target);
    else await like(target, { item: null, comment: null, superlike: false });
  });

  return (
    <Screen
      resetKey={targetId}
      failed={discover.failed && !discover.loaded && !paused}
      onRefresh={discover.reload}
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
          <View style={{ gap: space[3] }}>
            {(quick.error ?? notice) ? <Toast message={quick.error ?? notice ?? ''} /> : null}
            <Decision
              target={target}
              onPass={() => void quick.run('pass')}
              onLike={() => void quick.run('like')}
              onSuperlike={() => open({ target, item: null, superlike: true })}
            />
          </View>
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
      {!target && notice ? <Toast message={notice} /> : null}
      {target ? (
        <>
          <SwipeCard
            resetKey={target.accountId}
            onLeft={() => quick.run('pass')}
            onRight={() => quick.run('like')}
          >
            <ProfileView
              profile={target}
              distanceKm={discover.card?.distanceKm}
              onLike={(item) => open({ target, item, superlike: false })}
            />
          </SwipeCard>
          <Button
            label={t('citas.report', { name: nameOf(target) })}
            variant="ghost"
            small
            onPress={() => setReporting(target)}
          />
        </>
      ) : null}
      {reporting ? (
        <DatingReportSheet
          target={reporting}
          onClose={() => setReporting(null)}
          onDone={() => {
            setReporting(null);
            discover.dismiss(reporting);
          }}
        />
      ) : null}
      {liking ? (
        <LikeSheet
          key={liking.target.accountId}
          liking={liking}
          visible={sheetOpen}
          superlikesLeft={discover.superlikesLeft}
          onClose={() => setSheetOpen(false)}
          onSend={async (choice) => {
            await like(liking.target, choice);
            setSheetOpen(false);
          }}
        />
      ) : null}
      {paused ? (
        <>
          <EmptyState icon="ocultar" title={t('citas.pausedTitle')} text={t('citas.pausedText')} />
          <Button
            label={t('citas.unpause')}
            block
            loading={resume.busy}
            onPress={() => void resume.run()}
          />
          {resume.error ? <ErrorText>{resume.error}</ErrorText> : null}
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
    </Screen>
  );
}
