import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useEuros } from '@/purchases/useEuros';
import { ListSection } from '@/shell/ListSection';
import { useSearchResults, type SearchBlockProps } from '@/shell/useSearchResults';
import { tiendaApi } from './api';
import { ProductRow } from './ProductRow';

const SHOWN = 5;
const search = async (q: string) => (await tiendaApi.products({ q })).products.slice(0, SHOWN);

/** Lo que la Tienda aporta a la búsqueda global (TRV-05): productos por nombre o por tienda. */
export default function TiendaSearchResults({ query, onFound }: SearchBlockProps) {
  const { t } = useTranslation();
  const euros = useEuros();
  const found = useSearchResults(query, search, onFound);
  if (!found?.length) return null;
  return (
    <ListSection title={t('nav.tienda')}>
      {found.map(({ id, name, photoId, priceCents, shopName }, i) => (
        <ProductRow
          key={id}
          photoId={photoId}
          title={name}
          subtitle={`${euros(priceCents)} · ${shopName}`}
          last={i === found.length - 1}
          onPress={() => router.push({ pathname: '/tienda/producto/[id]', params: { id } })}
        />
      ))}
    </ListSection>
  );
}
