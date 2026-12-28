import { BIO_MAX, SocialProfileUpdateSchema, type SocialProfile } from '@lumen/contracts';
import { Button, StatusText, Switch, TextField, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { socialApi } from './api';
import { EditScreen } from '@/shell/EditScreen';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { leave } from './navigation';
import { pickPhotos, uploadPhoto } from './photos';
import { ProfileAvatar } from './PersonAvatar';
import { nameOf } from './profileName';

/** Foto de perfil: se elige en la galería, se limpia y se sube (SOC-01, SEC-31). */
function ProfilePhotoPicker({ profile }: { profile: SocialProfile }) {
  const { t } = useTranslation();
  const [photo, setPhoto] = useState(profile.photo);
  const change = useAction(async () => {
    const [first] = await pickPhotos(1);
    if (!first) return;
    const media = await uploadPhoto(first);
    setPhoto((await socialApi.setPhoto(media.id)).photo);
  });
  const remove = useAction(async () => setPhoto((await socialApi.setPhoto(null)).photo));
  return (
    <View style={{ alignItems: 'center', gap: space[2] }}>
      <ProfileAvatar name={nameOf(profile)} photo={photo} large />
      <Button
        label={t('social.changePhoto')}
        variant="ghost"
        small
        centered
        loading={change.busy}
        onPress={() => void change.run()}
      />
      {photo ? (
        <Button
          label={t('social.removeProfilePhoto')}
          variant="ghost"
          small
          centered
          loading={remove.busy}
          onPress={() => void remove.run()}
        />
      ) : null}
      <StatusText message={(change.error ?? remove.error) ? t('social.saveFailed') : null} />
    </View>
  );
}

function Form({ profile }: { profile: SocialProfile }) {
  const { t } = useTranslation();
  const [displayName, setDisplayName] = useState(profile.displayName ?? '');
  const [bio, setBio] = useState(profile.bio);
  const [link, setLink] = useState(profile.link ?? '');
  const [isPrivate, setPrivate] = useState(profile.private);
  const [showVerified, setShowVerified] = useState(profile.showVerified);
  const [aiAccount, setAiAccount] = useState(profile.aiAccount);
  const parsed = SocialProfileUpdateSchema.safeParse({
    displayName: displayName.trim() || null,
    bio,
    link: link.trim() || null,
    private: isPrivate,
    showVerified,
    aiAccount,
  });
  // «Guardar» solo sale cuando hay algo que guardar: fijo al pie tapaba el final del formulario.
  const changed =
    displayName.trim() !== (profile.displayName ?? '') ||
    bio !== profile.bio ||
    link.trim() !== (profile.link ?? '') ||
    isPrivate !== profile.private ||
    showVerified !== profile.showVerified ||
    aiAccount !== profile.aiAccount;
  const linkInvalid = !parsed.success && parsed.error.issues.some((i) => i.path[0] === 'link');
  const save = useAction(async () => {
    if (!parsed.success) return;
    await socialApi.update(parsed.data);
    leave();
  });
  return (
    <EditScreen
      title={t('social.editProfile')}
      save={save}
      canSave={parsed.success}
      changed={changed}
    >
      <ProfilePhotoPicker profile={profile} />
      <TextField
        label={t('social.name')}
        value={displayName}
        onChangeText={setDisplayName}
        maxLength={50}
      />
      <TextField
        label={t('social.bio')}
        help={t('social.bioHelp')}
        value={bio}
        onChangeText={setBio}
        maxLength={BIO_MAX}
        multiline
      />
      <TextField
        label={t('social.link')}
        help={t('social.linkHelp')}
        error={linkInvalid ? t('social.linkInvalid') : undefined}
        value={link}
        onChangeText={setLink}
        autoCapitalize="none"
        keyboardType="url"
      />
      <View>
        <Switch
          label={t('social.privateAccount')}
          description={t('social.privateAccountText')}
          value={isPrivate}
          onChange={setPrivate}
        />
        <Switch
          label={t('social.showVerified')}
          description={t('social.showVerifiedText')}
          value={showVerified}
          onChange={setShowVerified}
        />
        <Switch
          label={t('social.aiAccount')}
          description={t('social.aiAccountText')}
          value={aiAccount}
          onChange={setAiAccount}
          last
        />
      </View>
    </EditScreen>
  );
}

/** Editar perfil (m-soc-editar-perfil, SOC-01, SOC-02). */
export default function EditProfile() {
  const { t } = useTranslation();
  const { data, failed, reload } = useResource(socialApi.own);
  if (data) return <Form profile={data} />;
  return (
    <Screen
      loading
      failed={failed}
      onRefresh={reload}
      header={<ScreenHeader title={t('social.editProfile')} leading={<BackButton />} />}
    >
      {null}
    </Screen>
  );
}
