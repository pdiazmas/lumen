import { SHOP_PROBLEMS_DAYS } from '@lumen/contracts';
import { Text } from '@lumen/ui';
import { useTranslation } from 'react-i18next';

/** Qué parte de los pedidos recientes de una tienda no salió o no llegó, si alguno. */
export function ShopProblems({ percent }: { percent: number | null }) {
  const { t } = useTranslation();
  if (!percent) return null;
  return (
    <Text variant="bodySm" tone="inkMuted">
      {t('tienda.problems', { percent, count: SHOP_PROBLEMS_DAYS })}
    </Text>
  );
}
