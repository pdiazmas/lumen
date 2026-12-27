import { ListItem, type IconName } from '@lumen/ui';
import { router, type Href } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { compiledPillars, PILLAR_ICONS } from '@/pillars/registry';
import { ACCOUNT_LINKS } from '@/shell/accountLinks';
import { ListSection } from '@/shell/ListSection';
import { useSettingsGroups } from '@/shell/settingsGroups';
import type { SearchBlockProps } from '@/shell/useSearchResults';

interface Place {
  icon: IconName;
  title: string;
  subtitle?: string;
  keywords?: string;
  href: Href;
}

/** Sin mayúsculas ni tildes, como buscan los demás bloques. */
const plain = (text: string) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

/** Las partes de la propia app (pilares, cuenta y ajustes): quien se pierde con los menús las busca. */
export default function PlacesResults({ query, onFound }: SearchBlockProps) {
  const { t } = useTranslation();
  const places: Place[] = [
    ...compiledPillars().map((pillar) => ({
      icon: PILLAR_ICONS[pillar],
      title: t(`nav.${pillar}`),
      // Lo que se busca de Trabajo no lleva su nombre: «empleo», «currículum», «nómina».
      keywords: pillar === 'trabajo' ? t('trabajo.keywords') : undefined,
      href: `/${pillar}` as Href,
    })),
    ...ACCOUNT_LINKS.filter(({ key }) => key !== 'buscar').map(({ key, icon, href }) => ({
      icon,
      title: t(`nav.${key}`),
      keywords: key === 'ajustes' ? t('settings.keywords.settings') : undefined,
      href,
    })),
    ...useSettingsGroups().flatMap(({ title, entries }) =>
      entries.map((entry) => ({ ...entry, subtitle: title })),
    ),
  ];
  const words = plain(query).split(/\s+/).filter(Boolean);
  // Por el principio de cada palabra: «sa» no trae «Mensajes».
  const found = places.filter(({ title, keywords = '' }) => {
    const names = plain(`${title} ${keywords}`).split(/\s+/);
    return words.every((word) => names.some((name) => name.startsWith(word)));
  });
  const count = found.length;
  useEffect(() => onFound?.(count), [count, onFound]);
  if (!count) return null;
  return (
    <ListSection title={t('center.places')}>
      <View>
        {found.map(({ icon, title, subtitle, href }, i) => (
          <ListItem
            key={href.toString()}
            icon={icon}
            title={title}
            subtitle={subtitle}
            chevron
            last={i === count - 1}
            onPress={() => router.navigate(href)}
          />
        ))}
      </View>
    </ListSection>
  );
}
