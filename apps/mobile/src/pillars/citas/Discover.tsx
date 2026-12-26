import type { DatingProfile, DatingVisibility } from '@lumen/contracts';
import {
  Badge,
  announce,
  useAnnouncement,
  Button,
  EmptyState,
  IconButton,
  SecurityAlert,
  Toast,
  space,
  StatusText,
} from '@lumen/ui';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { ApiError } from '@/api/client';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { SwipeCard } from '@/shell/SwipeCard';
import { useFormatDate } from '@/shell/useFormatDate';
import { useStillHere } from '@/shell/useStillHere';
import { citasApi } from './api';
import { activeDate, DATE_FORMAT, hasStarted } from './datePlan';
import { DatingReportSheet } from './DatingReportSheet';
import { Decision } from './Decision';
import { LikeSheet, type Liking } from './LikeSheet';
import { PendingLikes } from './PendingLikes';
import { nameOf, ProfileView } from './ProfileView';
import { useDiscover, type LikeChoice } from './useDiscover';

/** Lo que tarda en volver a contar un toque al cambiar de persona: el segundo de un doble toque no. */
const SETTLE_MS = 400;

/** Descubrir (m-cit-descubrir, m-cit-perfil-ajeno): un perfil cada vez, entero, para decidir (CIT-05). */
export function Discover({
  visibility,
  onChanged,
}: {
  visibility: DatingVisibility;
  /** Ha cambiado su situación en Citas: ha quitado la pausa o le han retirado el perfil. */
  onChanged: () => void;
}) {
  const { paused } = visibility;
  const { t } = useTranslation();
  const discover = useDiscover();
  const stillHere = useStillHere();
  const when = useFormatDate(DATE_FORMAT);
  const [liking, setLiking] = useState<Liking | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  /** A quién se denuncia: se fija al abrir la hoja, aunque la tarjeta cambie. */
  const [reporting, setReporting] = useState<DatingProfile | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { data: date } = useFocusedResource(activeDate);
  const target = discover.card?.profile;
  const targetId = target?.accountId;
  const superliked = !!discover.card?.superlike;
  const finished = discover.loaded && !target && !paused;
  const spoken = target
    ? [
        t('citas.nameAge', { name: nameOf(target), age: target.age }),
        superliked ? t('citas.superlikedYou') : null,
      ]
        .filter(Boolean)
        .join('. ')
    : null;
  const previous = useRef<string | undefined>(undefined);
  const changedAt = useRef(0);
  useEffect(() => {
    // La primera persona ya se lee al abrir la pantalla; las siguientes llegan sin mover el foco.
    if (previous.current && targetId) {
      changedAt.current = Date.now();
      if (spoken) announce(spoken);
    }
    previous.current = targetId;
  }, [targetId, spoken]);
  useAnnouncement(finished ? t('citas.emptyTitle') : null, true);
  const open = (next: Liking) => {
    setLiking(next);
    setSheetOpen(true);
  };
  /** Con el perfil retirado mientras miraba, la portada lo dice; aquí cada toque daría un error. */
  const retired = (error: unknown): never => {
    if (error instanceof ApiError && error.code === 'FORBIDDEN') onChanged();
    throw error;
  };
  const like = async (profile: DatingProfile, choice: LikeChoice) => {
    const outcome = await discover.like(profile, choice).catch(retired);
    setNotice(outcome === 'gone' ? t('citas.gone', { name: nameOf(profile) }) : null);
    if (outcome === 'match' && stillHere()) router.push(`/citas/match/${profile.accountId}`);
  };
  /** Quitar la pausa: incógnito se queda como estaba. */
  const resume = useAction(async () => {
    await citasApi.setVisibility({ ...visibility, paused: false });
    onChanged();
    // Los perfiles se pidieron en pausa y llegaron vacíos.
    await discover.reload();
  });
  const [deciding, setDeciding] = useState<'like' | 'pass'>('like');
  const quick = useAction(async (action: 'like' | 'pass') => {
    if (!target || Date.now() - changedAt.current < SETTLE_MS) return;
    setNotice(null);
    setDeciding(action);
    if (action === 'pass') await discover.pass(target).catch(retired);
    else await like(target, { item: null, comment: null, superlike: false });
  });

  // El fallo con una persona no se queda debajo de la siguiente.
  const { reset } = quick;
  useEffect(reset, [targetId, reset]);

  return (
    <Screen
      resetKey={targetId}
      onRefresh={discover.reload}
      failed={!paused && !discover.loaded && discover.failed}
      loading={!paused && !discover.loaded && !discover.failed}
      header={
        <ScreenHeader
          big
          title={t('nav.citas')}
          actions={
            <>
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
              busy={quick.busy ? deciding : null}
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
          title={t(hasStarted(date) ? 'citas.dateInProgress' : 'citas.datePlanned')}
          text={t('citas.dateWith', { name: date.matchName, when: when(date.startsAt) })}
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
          {superliked ? <Badge icon="estrella" label={t('citas.superlikedYou')} /> : null}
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
          <StatusText message={resume.error} />
        </>
      ) : null}
      {finished ? (
        <>
          <EmptyState icon="citas" title={t('citas.emptyTitle')} text={t('citas.emptyText')} />
          <PendingLikes />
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
