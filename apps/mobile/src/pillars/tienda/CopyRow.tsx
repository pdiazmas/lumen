import { Button, Text, space, useAnnouncement } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useCopy } from '@/shell/useCopy';

/** Un dato largo que hay que llevarse a otra parte (un seguimiento, una dirección), con «Copiar». */
export function CopyRow({ label, value }: { label: string; value: string }) {
  const { t } = useTranslation();
  const { copy, copied } = useCopy();
  useAnnouncement(copied ? t('tienda.copied') : null, true);
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[3],
        paddingVertical: space[2],
      }}
    >
      <View style={{ flex: 1 }} accessible accessibilityLabel={`${label}: ${value}`}>
        <Text tone="inkMuted">{label}</Text>
        <Text selectable>{value}</Text>
      </View>
      <Button
        label={t(copied ? 'tienda.copied' : 'tienda.copy')}
        // En un pedido hay varios: cada uno dice qué copia.
        accessibilityLabel={copied ? undefined : t('tienda.copyName', { name: label })}
        variant="ghost"
        small
        onPress={() => void copy(value)}
      />
    </View>
  );
}
