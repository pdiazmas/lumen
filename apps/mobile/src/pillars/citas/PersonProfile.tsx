import type { DatingProfile, LikedItem, ReceivedLike } from '@lumen/contracts';
import { Button, StatusText, space } from '@lumen/ui';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { ActionError } from '@/api/actionError';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { goBack, useLeavePerson } from '@/shell/navigation';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useStillHere } from '@/shell/useStillHere';
import { citasApi, isShut } from './api';
import { DatingReportSheet } from './DatingReportSheet';
import { Decision } from './Decision';
import { GoneNotice } from './GoneNotice';
import { LikeNote } from './LikeNote';
import { LikeSheet } from './LikeSheet';
import { nameOf, ProfileView } from './ProfileView';
import { sendLike, sendPass, type LikeChoice } from './useDiscover';

const LIKES = '/citas/likes';

/** Contestar a quien te ha dado like, con su perfil delante; con mensaje, por la hoja de siempre. */
function Answer({
  profile,
  like,
  reload,
}: {
  profile: DatingProfile;
  like: ReceivedLike | null;
  reload: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const stillHere = useStillHere();
  const [gone, setGone] = useState(false);
  const [deciding, setDeciding] = useState<'like' | 'pass'>('like');
  const [liking, setLiking] = useState<LikedItem | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const name = nameOf(profile);
  const send = async (choice: LikeChoice) => {
    const { outcome } = await sendLike(profile, choice).catch((error: unknown) => {
      if (error instanceof ActionError) void reload();
      throw error;
    });
    if (outcome === 'gone') return setGone(true);
    if (!stillHere()) return;
    if (outcome === 'match') router.replace(`/citas/match/${profile.accountId}`);
    else goBack(LIKES);
  };
  const quick = useAction(async (action: 'like' | 'pass') => {
    setDeciding(action);
    if (action === 'like') return send({ item: null, comment: null, superlike: false });
    await sendPass(profile);
    if (stillHere()) goBack(LIKES);
  });
  if (gone) {
    return (
      <Screen header={<ScreenHeader title={name} leading={<BackButton />} />}>
        <GoneNotice title={t('citas.gone', { name })} />
      </Screen>
    );
  }
  return (
    <Screen
      // El nombre, con la edad, ya encabeza el perfil.
      header={<ScreenHeader title="" leading={<BackButton />} />}
      footer={
        <View style={{ gap: space[2] }}>
          <StatusText message={quick.error} />
          <Decision
            target={profile}
            busy={quick.busy ? deciding : null}
            onPass={() => void quick.run('pass')}
            onLike={() => void quick.run('like')}
          />
        </View>
      }
    >
      <ProfileView
        profile={profile}
        note={like ? <LikeNote name={name} like={like} /> : null}
        onLike={(item) => {
          setLiking(item);
          setSheetOpen(true);
        }}
      />
      <Report profile={profile} />
      {liking ? (
        <LikeSheet
          liking={{ target: profile, item: liking, superlike: false }}
          visible={sheetOpen}
          superlikesLeft={null}
          onClose={() => setSheetOpen(false)}
          onSend={send}
        />
      ) : null}
    </Screen>
  );
}

function Report({ profile }: { profile: DatingProfile }) {
  const { t } = useTranslation();
  const leave = useLeavePerson(profile.accountId, '/citas');
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        label={t('citas.report', { name: nameOf(profile) })}
        variant="ghost"
        small
        onPress={() => setOpen(true)}
      />
      {open ? (
        <DatingReportSheet target={profile} onClose={() => setOpen(false)} onDone={leave} />
      ) : null}
    </>
  );
}

/** El like que se contesta. Sin él se puede contestar igual: el perfil no espera a que cargue bien. */
const likeOf = async (id: string) => {
  const received = await citasApi.receivedLikes().catch(() => null);
  return received?.likes.find(({ profile }) => profile?.accountId === id) ?? null;
};

/**
 * El perfil de una persona concreta (m-cit-perfil-ajeno): el de un match, para repasarlo antes de
 * escribir o quedar, y el de quien te ha dado like, para contestar (CIT-09, CIT-10).
 */
export default function PersonProfile() {
  const { t } = useTranslation();
  const { id, responder } = useLocalSearchParams<{ id: string; responder?: string }>();
  const load = useCallback(async () => {
    const [profile, like] = await Promise.all([
      citasApi.profile(id).catch((error: unknown) => {
        if (isShut(error)) return null;
        throw error;
      }),
      responder ? likeOf(id) : null,
    ]);
    return { profile, like };
  }, [id, responder]);
  const { data, failed, missing, reload } = useFocusedResource(load);
  // Es quien mira quien no puede entrar: la portada dice por qué.
  if (data && !data.profile) return <Redirect href="/citas" />;
  const shown = missing ? null : data?.profile;
  if (shown && responder) return <Answer profile={shown} like={data!.like} reload={reload} />;
  return (
    <Screen
      failed={failed && !missing && !data}
      loading={!data && !failed && !missing}
      onRefresh={reload}
      header={<ScreenHeader title={shown ? '' : t('nav.citas')} leading={<BackButton />} />}
    >
      {missing ? <GoneNotice title={t('citas.personGone')} /> : null}
      {shown ? (
        <>
          <ProfileView profile={shown} />
          <Report profile={shown} />
        </>
      ) : null}
    </Screen>
  );
}
