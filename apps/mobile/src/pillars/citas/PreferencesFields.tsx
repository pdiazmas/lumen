import {
  DATING_AGE_MAX,
  DATING_AGE_MIN,
  DATING_DISTANCE_MAX_KM,
  GenderSchema,
  IntentionSchema,
  type DatingPreferences,
  type Gender,
  type Intention,
} from '@lumen/contracts';
import { Chip, ListItem, Switch, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { ListSection } from '@/shell/ListSection';
import { LocationNotice } from './LocationNotice';
import { Stepper } from './Stepper';
import { hasPlans } from '@/pillars/registry';

const DISTANCE_STEP = 5;

const toggled = <T,>(items: T[], item: T) =>
  items.includes(item) ? items.filter((i) => i !== item) : [...items, item];

/** Filtro por intención (CIT-30): solo con Plus o Premium; si no, lleva a los planes. */
function IntentionFilter({
  value,
  onChange,
  allowed,
  friends,
}: {
  value: Intention[];
  onChange: (value: Intention[]) => void;
  allowed: boolean;
  /** Busca amistad: ver solo a quien busca lo mismo no es de pago. */
  friends: boolean;
}) {
  const { t } = useTranslation();
  return (
    <ListSection title={t('citas.intentionFilter')}>
      {allowed ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          {IntentionSchema.options.map((intention) => (
            <Chip
              key={intention}
              label={t(`citas.intention.${intention}`)}
              selected={value.includes(intention)}
              onPress={() => onChange(toggled(value, intention))}
            />
          ))}
        </View>
      ) : (
        <>
          {friends ? (
            <Switch
              label={t('citas.onlyFriends')}
              value={value.length === 1 && value[0] === 'amistad'}
              onChange={(only) => onChange(only ? ['amistad'] : [])}
            />
          ) : null}
          {hasPlans() ? (
            <ListItem
              title={t('citas.intentionFilterPlus')}
              chevron
              last
              onPress={() => router.push('/citas/planes')}
            />
          ) : null}
        </>
      )}
    </ListSection>
  );
}

/**
 * A quién quieres ver (CIT-34): géneros, edad, distancia y ampliar si se acaban los perfiles. Con
 * `filters`, también el filtro por intención de los planes de pago (true) o el acceso a ellos (false).
 */
export function PreferencesFields({
  value,
  onChange,
  located,
  filters,
  intention,
}: {
  value: DatingPreferences;
  onChange: (value: DatingPreferences) => void;
  /** LUMEN guarda una ubicación aproximada con la que medir distancias. */
  located: boolean;
  filters?: boolean;
  /** Lo que busca quien elige. */
  intention?: Intention;
}) {
  const { t } = useTranslation();
  const set = (change: Partial<DatingPreferences>) => onChange({ ...value, ...change });
  const toggle = (gender: Gender) => set({ interestedIn: toggled(value.interestedIn, gender) });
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
        <LocationNotice located={located} />
      </ListSection>
      <Switch
        label={t('citas.expandRange')}
        value={value.expandRange}
        onChange={(expandRange) => set({ expandRange })}
        last
      />
      {filters === undefined ? null : (
        <IntentionFilter
          value={value.intentions}
          onChange={(intentions) => set({ intentions })}
          allowed={filters}
          friends={intention === 'amistad'}
        />
      )}
    </View>
  );
}
