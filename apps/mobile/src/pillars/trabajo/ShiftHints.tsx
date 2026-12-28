import { Text } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

/** Jornada diaria ordinaria: más, solo si el convenio lo permite (Estatuto de los Trabajadores, 34.3). */
const DAILY_HOURS = 9;
/** A partir de aquí hay un descanso de al menos quince minutos (34.4). */
const BREAK_HOURS = 6;
/** Trabajo nocturno: de 22:00 a 6:00 (36.1). */
const NIGHT = { from: 22, to: 6 };

const atNight = (startsAt: string, hours: number) => {
  const [hour = 0, minutes = 0] = startsAt.split(':').map(Number);
  const start = hour + minutes / 60;
  return start < NIGHT.to || start + hours > NIGHT.from;
};

/** Lo que conviene saber de un turno antes de publicarlo; avisa, no impide. */
export function ShiftHints({ startsAt, hours }: { startsAt: string; hours: number }) {
  const { t } = useTranslation();
  const hints = [
    hours > DAILY_HOURS ? t('trabajo.shift.longDay', { max: DAILY_HOURS }) : null,
    hours > BREAK_HOURS ? t('trabajo.shift.break', { max: BREAK_HOURS }) : null,
    atNight(startsAt, hours) ? t('trabajo.shift.night') : null,
  ].filter((hint) => hint !== null);
  if (!hints.length) return null;
  return (
    <View>
      {hints.map((hint) => (
        <Text key={hint} variant="bodySm" tone="inkMuted">
          {hint}
        </Text>
      ))}
    </View>
  );
}
