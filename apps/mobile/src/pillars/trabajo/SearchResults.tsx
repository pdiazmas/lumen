import { ListItem } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { ListSection } from '@/shell/ListSection';
import { ApiError } from '@/api/client';
import { useSearchResults, type SearchBlockProps } from '@/shell/useSearchResults';
import { trabajoApi } from './api';

const SHOWN = 5;
/** Sin la edad verificada, Trabajo no enseña ofertas (NUC-06): no aporta nada, pero no ha fallado. */
const search = async (q: string) => {
  try {
    return (await trabajoApi.jobs({ q })).jobs.slice(0, SHOWN);
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return [];
    throw error;
  }
};

/** Lo que Trabajo aporta a la búsqueda global (TRV-05): ofertas abiertas que casan con el texto. */
export default function TrabajoSearchResults({ query, onFound }: SearchBlockProps) {
  const { t } = useTranslation();
  const jobs = useSearchResults(query, search, onFound);
  if (!jobs?.length) return null;
  return (
    <ListSection title={t('nav.trabajo')}>
      <View>
        {jobs.map((job, i) => (
          <ListItem
            key={job.id}
            icon="trabajo"
            title={job.title}
            subtitle={job.company.name}
            chevron
            last={i === jobs.length - 1}
            onPress={() =>
              router.push({ pathname: '/trabajo/oferta/[id]', params: { id: job.id } })
            }
          />
        ))}
      </View>
    </ListSection>
  );
}
