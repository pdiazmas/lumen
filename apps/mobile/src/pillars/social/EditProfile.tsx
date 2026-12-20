import { BIO_MAX, SocialProfileUpdateSchema, type SocialProfile } from '@lumen/contracts';
import { Avatar, Button, Switch, Text, TextField, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { socialApi } from './api';
import { nameOf } from './ProfileHeader';

function Form({ profile }: { profile: SocialProfile }) {
  const { t } = useTranslation();
  const [displayName, setDisplayName] = useState(profile.displayName ?? '');
  const [bio, setBio] = useState(profile.bio);
  const [link, setLink] = useState(profile.link ?? '');
  const [isPrivate, setPrivate] = useState(profile.private);
  const [showVerified, setShowVerified] = useState(profile.showVerified);
  const parsed = SocialProfileUpdateSchema.safeParse({
    displayName: displayName.trim() || null,
    bio,
    link: link.trim() || null,
    private: isPrivate,
    showVerified,
  });
  const linkInvalid = !parsed.success && parsed.error.issues.some((i) => i.path[0] === 'link');
  const save = useAction(async () => {
    if (!parsed.success) return;
    await socialApi.update(parsed.data);
    router.back();
  });
  return (
    <Screen
      header={<ScreenHeader title={t('social.editProfile')} leading={<BackButton />} />}
      footer={
        <View style={{ gap: space[2] }}>
          {save.error ? <Text tone="danger">{t('social.saveFailed')}</Text> : null}
          <Button
            label={t('social.save')}
            block
            loading={save.busy}
            onPress={parsed.success && !save.busy ? () => void save.run() : undefined}
          />
        </View>
      }
    >
      <View style={{ alignItems: 'center' }}>
        <Avatar name={nameOf(profile)} large />
      </View>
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
          value={showVerified}
          onChange={setShowVerified}
          last
        />
      </View>
    </Screen>
  );
}

/** Editar perfil (m-soc-editar-perfil, SOC-01, SOC-02). La foto llega con las publicaciones (D-47). */
export default function EditProfile() {
  const { data } = useResource(socialApi.own);
  return data ? <Form profile={data} /> : null;
}
