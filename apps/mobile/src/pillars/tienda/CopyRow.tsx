import { Button, Text, space, useAnnouncement } from '@lumen/ui';
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

/** Un dato largo que hay que llevarse a otra parte (un seguimiento, una dirección), con «Copiar». */
export function CopyRow({ label, value }: { label: string; value: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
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
        variant="ghost"
        small
        onPress={() => void Clipboard.setStringAsync(value).then(() => setCopied(true))}
      />
    </View>
  );
}
