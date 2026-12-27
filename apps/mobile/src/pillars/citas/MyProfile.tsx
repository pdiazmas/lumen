import type { DatingProfile } from '@lumen/contracts';
import { Button, IconButton, Text, space } from '@lumen/ui';
import { Redirect, router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { ProgressBar } from '@/shell/ProgressBar';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { citasApi } from './api';
import { ProfileView } from './ProfileView';

/** Así te ven (m-cit-mi-perfil): el perfil propio, lo completo que está y editarlo. */
function MyProfile({ profile }: { profile: DatingProfile }) {
  const { t } = useTranslation();
  return (
    <Screen
      header={
        <ScreenHeader
          title={t('citas.seeYou')}
          leading={<BackButton />}
          actions={
            <IconButton
              icon="ajustes"
              label={t('citas.settings')}
              onPress={() => router.push('/citas/ajustes')}
            />
          }
        />
      }
      footer={
        <Button
          label={t('citas.editProfile')}
          variant="primary"
          block
          onPress={() => router.push('/citas/perfil')}
        />
      }
    >
      <ProfileView profile={profile} />
      <View
        accessible
        accessibilityLabel={t('citas.completeLabel', { value: profile.completeness })}
        style={{ gap: space[2] }}
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text variant="bodySm">{t('citas.complete')}</Text>
          <Text variant="bodySm" tone="inkMuted">
            {`${profile.completeness} %`}
          </Text>
        </View>
        <ProgressBar value={profile.completeness / 100} tone="ink" />
      </View>
    </Screen>
  );
}

/** Ruta /citas/mi-perfil: carga el perfil propio y vuelve a cargarlo tras editarlo. */
export default function MyProfileScreen() {
  const { t } = useTranslation();
  const { data, failed, reload } = useFocusedResource(citasApi.status);
  if (!data) {
    return (
      <Screen
        onRefresh={reload}
        failed={failed}
        loading={!failed}
        header={<ScreenHeader title={t('citas.seeYou')} leading={<BackButton />} />}
      >
        {null}
      </Screen>
    );
  }
  // Sin perfil (o sin verificar) no hay nada que enseñar: la portada de Citas invita a crearlo.
  return data.profile && data.verified && !data.removed ? (
    <MyProfile profile={data.profile} />
  ) : (
    <Redirect href="/citas" />
  );
}
