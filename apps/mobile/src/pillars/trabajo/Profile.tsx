import {
  AVAILABILITIES,
  COMPANY_NAME_MAX,
  JOB_PROVINCES,
  LANGUAGE_LEVELS,
  PROFILE_ITEMS_MAX,
  PROFILE_SKILLS_MAX,
  SCHOOL_NAME_MAX,
  type JobProvince,
  type Language,
  type WorkProfile,
} from '@lumen/contracts';
import {
  Button,
  Chip,
  IconButton,
  ListItem,
  Sheet,
  Switch,
  Text,
  TextField,
  announce,
  space,
} from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { EditScreen } from '@/shell/EditScreen';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { HorizontalRow } from '@/shell/HorizontalRow';
import { ListSection, SectionTitle } from '@/shell/ListSection';
import { useUnsaved } from '@/shell/useUnsaved';
import { useNeedsVerification } from '@/shell/VerifyFirst';
import { trabajoApi } from './api';
import { Lacking } from './Lacking';
import { parseSkills, useSkillsError } from './texts';
import { ProfileDocuments } from './ProfileDocuments';
import { PeriodEntries } from './PeriodEntries';
import { VerifyWork } from './VerifyWork';

/** Un perfil a medio escribir: la provincia la elige cada cual, no se da por supuesta. */
type Draft = Omit<WorkProfile, 'province'> & { province: JobProvince | null };

const EMPTY: Draft = {
  name: '',
  headline: '',
  about: '',
  province: null,
  experience: [],
  education: [],
  skills: [],
  languages: [],
  availability: 'inmediata',
  openToWork: true,
};

/** El formulario entero como texto: comparar dos dice si hay cambios sin guardar. */
const snapshot = (profile: Draft, skills: string) => JSON.stringify([profile, skills]);

function LanguageSheet({ onAdd, onClose }: { onAdd: (l: Language) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [level, setLevel] = useState<Language['level']>('intermedio');
  return (
    <Sheet visible title={t('trabajo.addLanguage')} onClose={onClose}>
      <TextField label={t('trabajo.language')} value={name} onChangeText={setName} maxLength={30} />
      <View
        accessibilityRole="radiogroup"
        style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}
      >
        {LANGUAGE_LEVELS.map((item) => (
          <Chip
            key={item}
            label={t(`trabajo.level.${item}`)}
            selected={level === item}
            onPress={() => setLevel(item)}
          />
        ))}
      </View>
      <Button
        label={t('common.add')}
        block
        onPress={name.trim() ? () => onAdd({ name: name.trim(), level }) : undefined}
      />
    </Sheet>
  );
}

/**
 * Perfil profesional (m-tra-perfil; TRA-01, TRA-03). Es propio de Trabajo: no enseña nada de
 * Social ni de Citas. Con él se hacen las candidaturas y se gestiona una empresa.
 */
export default function Profile() {
  const { t } = useTranslation();
  const skillsError = useSkillsError();
  const { oferta } = useLocalSearchParams<{ oferta?: string }>();
  const { data, failed, reload } = useFocusedResource(trabajoApi.profile);
  const [profile, setProfile] = useState<Draft>(EMPTY);
  const [skills, setSkills] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [addingLanguage, setAddingLanguage] = useState(false);
  const [savedOnce, setSavedOnce] = useState(false);
  // Lo último guardado (o cargado), para saber si hay cambios que guardar.
  const [baseline, setBaseline] = useState(snapshot(EMPTY, ''));
  // Lo que venga del servidor rellena el formulario una sola vez: después manda lo que se escribe.
  useEffect(() => {
    if (!data || loaded) return;
    setLoaded(true);
    if (data.profile) {
      setProfile(data.profile);
      setSkills(data.profile.skills.join(', '));
      setBaseline(snapshot(data.profile, data.profile.skills.join(', ')));
    }
  }, [data, loaded]);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setProfile((current) => ({ ...current, [key]: value }));
  const exists = Boolean(data?.profile) || savedOnce;
  const save = useAction(async () => {
    const { province } = profile;
    if (!province) return;
    await trabajoApi.saveProfile({
      ...profile,
      province,
      skills: parseSkills(skills),
    });
    setSavedOnce(true);
    setBaseline(snapshot(profile, skills));
    if (exists || !oferta) return;
    // Venía de inscribirse: con el perfil hecho, lo siguiente es la oferta.
    announce(t('trabajo.said.profileSaved'));
    router.navigate({ pathname: '/trabajo/oferta/[id]', params: { id: oferta } });
  });
  const changed = snapshot(profile, skills) !== baseline;
  // Con el botón apagado, qué falta por rellenar.
  const missing = [
    profile.name.trim() ? null : t('trabajo.name'),
    profile.headline.trim() ? null : t('trabajo.headline'),
    profile.province ? null : t('trabajo.whereLabel'),
  ].filter((field) => field !== null);
  const unsaved = useUnsaved(loaded && changed);
  // Se pide antes de rellenar nada: al guardar, el servidor no lo aceptaría.
  const unverified = useNeedsVerification(loaded && !data?.profile);
  if (unverified) return <VerifyWork title={t('trabajo.profile')} back="/trabajo/perfil" />;
  // Sin lo guardado no se pinta el formulario: vacío parecería un perfil nuevo y «Guardar» pisaría
  // el de verdad al volver la conexión.
  if (!loaded) {
    return (
      <Screen
        onRefresh={reload}
        failed={failed}
        loading={!failed}
        header={<ScreenHeader title={t('trabajo.profile')} leading={<BackButton />} />}
      >
        {null}
      </Screen>
    );
  }
  return (
    <EditScreen
      title={t('trabajo.profile')}
      save={save}
      canSave={Boolean(!missing.length && !skillsError(skills, PROFILE_SKILLS_MAX))}
      changed={changed}
    >
      {/* Arriba del todo: al final del formulario quedaba junto al pie «Guardar» y no se llegaba. */}
      {exists ? (
        <ListSection title={t('trabajo.hiring')}>
          <ListItem
            icon="trabajo"
            title={t('trabajo.myCompanies')}
            subtitle={t('trabajo.myCompaniesText')}
            chevron
            last
            onPress={() => router.push('/trabajo/empresas')}
          />
        </ListSection>
      ) : null}
      {data?.workRating ? (
        <View style={{ gap: space[1] }}>
          <SectionTitle>{t('trabajo.rate.mineTitle')}</SectionTitle>
          <Text>{t('trabajo.rate.summary', data.workRating)}</Text>
          <Text variant="bodySm" tone="inkMuted">
            {t('trabajo.rate.mineText')}
          </Text>
        </View>
      ) : null}
      {savedOnce && !changed ? <Text tone="success">{t('trabajo.profileSaved')}</Text> : null}
      {unsaved.sheet}
      <Switch
        label={t('trabajo.openToWork')}
        description={t('trabajo.openToWorkText')}
        value={profile.openToWork}
        onChange={(value) => set('openToWork', value)}
        last
      />
      <TextField
        label={t('trabajo.name')}
        value={profile.name}
        onChangeText={(value) => set('name', value)}
        maxLength={60}
        autoComplete="name"
      />
      <TextField
        label={t('trabajo.headline')}
        help={t('trabajo.headlineHelp')}
        value={profile.headline}
        onChangeText={(value) => set('headline', value)}
        maxLength={100}
      />
      <TextField
        label={t('trabajo.aboutMe')}
        value={profile.about}
        onChangeText={(value) => set('about', value)}
        maxLength={600}
        multiline
      />
      <View style={{ gap: space[2] }}>
        <SectionTitle>{t('trabajo.whereLabel')}</SectionTitle>
        <HorizontalRow>
          {JOB_PROVINCES.map((item) => (
            <Chip
              key={item}
              label={t(`trabajo.province.${item}`)}
              selected={profile.province === item}
              onPress={() => set('province', item)}
            />
          ))}
        </HorizontalRow>
      </View>
      <View style={{ gap: space[2] }}>
        <SectionTitle>{t('trabajo.availability')}</SectionTitle>
        <HorizontalRow>
          {AVAILABILITIES.map((item) => (
            <Chip
              key={item}
              label={t(`trabajo.available.${item}`)}
              selected={profile.availability === item}
              onPress={() => set('availability', item)}
            />
          ))}
        </HorizontalRow>
      </View>
      <TextField
        label={t('trabajo.skills')}
        help={t('trabajo.skillsHelp')}
        error={skillsError(skills, PROFILE_SKILLS_MAX)}
        value={skills}
        onChangeText={setSkills}
        autoCapitalize="none"
        maxLength={400}
      />
      <PeriodEntries
        title={t('trabajo.experience')}
        addLabel={t('trabajo.addExperience')}
        labels={{
          what: t('trabajo.role.label'),
          where: t('trabajo.companyField'),
          whereMax: COMPANY_NAME_MAX,
        }}
        max={PROFILE_ITEMS_MAX}
        entries={profile.experience.map(({ role, company, ...years }) => ({
          what: role,
          where: company,
          ...years,
        }))}
        onChange={(entries) =>
          set(
            'experience',
            entries.map(({ what, where, ...years }) => ({ role: what, company: where, ...years })),
          )
        }
      />
      <PeriodEntries
        title={t('trabajo.education')}
        addLabel={t('trabajo.addEducation')}
        labels={{
          what: t('trabajo.degree'),
          where: t('trabajo.school'),
          whereMax: SCHOOL_NAME_MAX,
        }}
        max={PROFILE_ITEMS_MAX}
        entries={profile.education.map(({ title, school, ...years }) => ({
          what: title,
          where: school,
          ...years,
        }))}
        onChange={(entries) =>
          set(
            'education',
            entries.map(({ what, where, ...years }) => ({ title: what, school: where, ...years })),
          )
        }
      />
      <ListSection title={t('trabajo.languages')}>
        {profile.languages.map((language, index) => (
          <ListItem
            key={`${index}:${language.name}`}
            title={language.name}
            subtitle={t(`trabajo.level.${language.level}`)}
            last={index === profile.languages.length - 1}
            trailing={
              <IconButton
                icon="papelera"
                label={t('trabajo.removeEntry', { name: language.name })}
                onPress={() =>
                  set(
                    'languages',
                    profile.languages.filter((_, i) => i !== index),
                  )
                }
              />
            }
          />
        ))}
        <View style={{ marginTop: space[2] }}>
          <Button
            label={t('trabajo.addLanguage')}
            variant="secondary"
            icon="anadir"
            small
            onPress={
              profile.languages.length < PROFILE_ITEMS_MAX
                ? () => setAddingLanguage(true)
                : undefined
            }
          />
        </View>
      </ListSection>
      <Lacking fields={missing} />
      {exists ? <ProfileDocuments /> : null}
      {addingLanguage ? (
        <LanguageSheet
          onClose={() => setAddingLanguage(false)}
          onAdd={(language) => {
            set('languages', [...profile.languages, language]);
            setAddingLanguage(false);
          }}
        />
      ) : null}
    </EditScreen>
  );
}
