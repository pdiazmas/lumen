import type { HomeItem } from '@lumen/contracts';
import { Avatar, Text, radius, space, useTheme } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { SummaryCard } from './SummaryCard';
import { homeItemText, TOPIC_ICONS } from './text';

/** Cuánto se monta cada foto sobre la anterior en la fila de personas. */
const OVERLAP = -space[3];

/**
 * Novedad de un pilar en Inicio (m-trv-inicio, TRV-02): quién está detrás, qué ha pasado y a
 * dónde lleva.
 */
export function HomeCard({ item }: { item: HomeItem }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { title, subtitle, href } = homeItemText(item, t);
  return (
    <SummaryCard
      icon={TOPIC_ICONS[item.topic]}
      label={t(`center.topic.${item.topic}`)}
      href={href}
      accessibilityLabel={`${title}. ${subtitle}`}
    >
      {/* Quién y qué en una sola fila, como cualquier fila de lista. */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
        {item.actors.length ? (
          <View style={{ flexDirection: 'row' }}>
            {item.actors.map((person, i) => (
              <View
                key={person.accountId}
                style={{
                  marginLeft: i ? OVERLAP : 0,
                  borderRadius: radius.full,
                  borderWidth: 2,
                  borderColor: colors.surface1,
                }}
              >
                <Avatar name={person.displayName ?? person.username} verified={person.verified} />
              </View>
            ))}
          </View>
        ) : null}
        <View style={{ flex: 1, gap: space[1] }}>
          <Text variant="titleSm">{title}</Text>
          <Text variant="bodySm" tone="inkMuted">
            {subtitle}
          </Text>
        </View>
      </View>
    </SummaryCard>
  );
}
