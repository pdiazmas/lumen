import type { SellerIdentity } from '@lumen/contracts';
import { Text } from '@lumen/ui';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useResource } from '@/api/useResource';

/** Quién vende, con su NIF y cómo escribirle: se lee antes de pagar (NUC-06). */
export function SoldBy({
  id,
  load,
}: {
  id: string;
  load: (id: string) => Promise<SellerIdentity>;
}) {
  const { t } = useTranslation();
  const { data, failed } = useResource(useCallback(() => load(id), [id, load]));
  if (!data && !failed) return null;
  const business = data?.business;
  const said = business
    ? [
        t('business.soldBy', { ...business, name: business.legalName }),
        business.healthRegistry && t('business.registry', { number: business.healthRegistry }),
      ]
        .filter(Boolean)
        .join(' ')
    : t(failed ? 'business.failed' : 'business.unknown');
  return (
    <Text variant="bodySm" tone="inkMuted">
      {said}
    </Text>
  );
}
