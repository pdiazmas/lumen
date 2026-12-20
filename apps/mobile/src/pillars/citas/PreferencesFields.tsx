import {
  DATING_AGE_MAX,
  DATING_AGE_MIN,
  DATING_DISTANCE_MAX_KM,
  GenderSchema,
  type DatingPreferences,
  type Gender,
} from '@lumen/contracts';
import { Chip, Switch, space } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { ListSection } from '@/shell/ListSection';
import { Stepper } from './Stepper';

const DISTANCE_STEP = 5;

/** A quién quieres ver (CIT-34): géneros, edad, distancia y ampliar si se acaban los perfiles. */
export function PreferencesFields({
  value,
  onChange,
}: {
  value: DatingPreferences;
  onChange: (value: DatingPreferences) => void;
}) {
  const { t } = useTranslation();
  const set = (change: Partial<DatingPreferences>) => onChange({ ...value, ...change });
  const toggle = (gender: Gender) =>
    set({
      interestedIn: value.interestedIn.includes(gender)
        ? value.interestedIn.filter((g) => g !== gender)
        : [...value.interestedIn, gender],
    });
  return (
    <View style={{ gap: space[6] }}>
      <ListSection title={t('citas.interestedIn')}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          {GenderSchema.options.map((gender) => (
            <Chip
              key={gender}
              label={t(`citas.gendersPlural.${gender}`)}
              selected={value.interestedIn.includes(gender)}
              onPress={() => toggle(gender)}
            />
          ))}
        </View>
      </ListSection>
      <ListSection title={t('citas.preferences')}>
        <Stepper
          label={t('citas.ageMin')}
          value={value.ageMin}
          min={DATING_AGE_MIN}
          max={value.ageMax}
          onChange={(ageMin) => set({ ageMin })}
        />
        <Stepper
          label={t('citas.ageMax')}
          value={value.ageMax}
          min={value.ageMin}
          max={DATING_AGE_MAX}
          onChange={(ageMax) => set({ ageMax })}
        />
        <Stepper
          label={t('citas.distance')}
          value={value.maxDistanceKm}
          min={DISTANCE_STEP}
          max={DATING_DISTANCE_MAX_KM}
          step={DISTANCE_STEP}
          format={(km) => t('citas.km', { value: km })}
          onChange={(maxDistanceKm) => set({ maxDistanceKm })}
        />
      </ListSection>
      <Switch
        label={t('citas.expandRange')}
        value={value.expandRange}
        onChange={(expandRange) => set({ expandRange })}
        last
      />
    </View>
  );
}
