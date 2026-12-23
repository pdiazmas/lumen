import type { Mandate } from '@lumen/contracts';
import { Button, ListItem } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { ListSection } from '@/shell/ListSection';
import { useFormatDate } from '@/shell/useFormatDate';

/** Empresas que pueden pasar recibos (BAN-39), cada una con su botón de quitar o devolver el permiso. */
export function Mandates({
  mandates,
  onToggle,
}: {
  mandates: Mandate[];
  onToggle: (mandate: Mandate) => void;
}) {
  const { t } = useTranslation();
  const date = useFormatDate({ dateStyle: 'medium' });
  if (!mandates.length) return null;
  return (
    <ListSection title={t('banco.debits.mandates')}>
      <View>
        {mandates.map((mandate, i) => (
          <ListItem
            key={mandate.id}
            icon="calendario"
            title={mandate.creditor}
            subtitle={t(mandate.allowed ? 'banco.debits.allowedSince' : 'banco.debits.blocked', {
              date: date(mandate.since),
            })}
            trailing={
              <Button
                label={t(mandate.allowed ? 'banco.debits.block' : 'banco.debits.allow')}
                variant="ghost"
                small
                accessibilityLabel={t(
                  mandate.allowed ? 'banco.debits.blockTo' : 'banco.debits.allowTo',
                  { name: mandate.creditor },
                )}
                onPress={() => onToggle(mandate)}
              />
            }
            last={i === mandates.length - 1}
          />
        ))}
      </View>
    </ListSection>
  );
}
