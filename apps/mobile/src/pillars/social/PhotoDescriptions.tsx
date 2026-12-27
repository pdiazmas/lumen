import { ALT_MAX } from '@lumen/contracts';
import { Button, ListItem, Sheet, Text, TextField, space } from '@lumen/ui';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

const THUMB = { width: 56, height: 56, borderRadius: 8, overflow: 'hidden' } as const;

/** Describir cada foto o vídeo para quien no lo ve: lo lee el lector de pantalla (NFR-13). */
export function PhotoDescriptions({
  items,
  alts,
  onChange,
}: {
  items: { key: string; preview?: ReactNode }[];
  /** Descripción de cada una, por su clave. */
  alts: Record<string, string>;
  onChange: (alts: Record<string, string>) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const written = items.filter(({ key }) => alts[key]?.trim()).length;
  return (
    <>
      <ListItem
        icon="ver"
        fullText
        title={t('social.descriptions')}
        subtitle={t('social.descriptionsHelp')}
        trailing={
          written ? (
            <Text variant="bodySm" tone="inkMuted">
              {`${written}/${items.length}`}
            </Text>
          ) : undefined
        }
        chevron
        onPress={() => setOpen(true)}
      />
      {open ? (
        <Sheet visible title={t('social.descriptions')} onClose={() => setOpen(false)}>
          <View style={{ gap: space[4] }}>
            {items.map(({ key, preview }, i) => (
              <View key={key} style={{ flexDirection: 'row', gap: space[3] }}>
                {preview ? <View style={THUMB}>{preview}</View> : null}
                <View style={{ flex: 1 }}>
                  <TextField
                    label={t('social.descriptionOf', { index: i + 1 })}
                    value={alts[key] ?? ''}
                    onChangeText={(alt) => onChange({ ...alts, [key]: alt })}
                    maxLength={ALT_MAX}
                    multiline
                  />
                </View>
              </View>
            ))}
            <Button label={t('social.done')} block onPress={() => setOpen(false)} />
          </View>
        </Sheet>
      ) : null}
    </>
  );
}
