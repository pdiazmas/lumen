import type { WorkProfile } from '@lumen/contracts';
import { Badge, Text, space } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

/** Un apartado del perfil: su título y una línea por entrada. Vacío, no se pinta. */
function Lines({ title, lines }: { title: string; lines: string[] }) {
  if (!lines.length) return null;
  return (
    <View>
      <Text variant="label" tone="inkMuted">
        {title}
      </Text>
      {lines.map((line, i) => (
        <Text key={`${i}:${line}`}>{line}</Text>
      ))}
    </View>
  );
}

/** El resto del perfil profesional de un candidato: lo que no cabe en su tarjeta (TRA-12). */
export function ApplicantProfile({ profile }: { profile: WorkProfile }) {
  const { t } = useTranslation();
  const years = (entry: { fromYear: number; toYear: number | null }) =>
    `${entry.fromYear} – ${entry.toYear ?? t('trabajo.present')}`;
  return (
    <View style={{ gap: space[3] }}>
      {profile.openToWork ? (
        <Badge label={t('trabajo.openToWork')} tone="success" icon="confirmar" />
      ) : null}
      <Lines title={t('trabajo.presentation')} lines={profile.about ? [profile.about] : []} />
      <Lines
        title={t('trabajo.experience')}
        lines={profile.experience.map((item) => `${item.role}, ${item.company} · ${years(item)}`)}
      />
      <Lines
        title={t('trabajo.education')}
        lines={profile.education.map((item) => `${item.title}, ${item.school} · ${years(item)}`)}
      />
      <Lines
        title={t('trabajo.languages')}
        lines={profile.languages.map((item) => `${item.name}: ${t(`trabajo.level.${item.level}`)}`)}
      />
    </View>
  );
}
