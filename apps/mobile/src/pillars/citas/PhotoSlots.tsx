import { DATING_PHOTOS_MAX, DATING_PHOTOS_MIN, type DatingMedia } from '@lumen/contracts';
import { Icon, IconButton, Text, radius, space, useTheme } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { useAction } from '@/api/useAction';
import { encodePhoto, pickPhotos } from '@/media/photos';
import { citasApi } from './api';
import { CitasPhoto } from './CitasMedia';

const CELL = { width: '31%', aspectRatio: 4 / 5, borderRadius: radius.md } as const;
/** La foto llena su casilla: con CELL otra vez saldría al 31 % del 31 %, diminuta. */
const FILL = { width: '100%', height: '100%', borderRadius: radius.md } as const;
const EMPTY = { alignItems: 'center', justifyContent: 'center', borderWidth: 1 } as const;

/** Elige fotos en la galería, las limpia en el móvil y las sube (el servidor las limpia otra vez). */
export async function uploadPickedPhotos(limit: number): Promise<DatingMedia[] | null> {
  const picked = await pickPhotos(limit);
  if (!picked) return null;
  const uploaded = [];
  for (const photo of picked) uploaded.push(await citasApi.uploadPhoto(await encodePhoto(photo)));
  return uploaded;
}

/** Fotos del perfil de Citas (m-cit-crear-perfil): de 3 a 6, en orden. */
export function PhotoSlots({
  photos,
  onChange,
}: {
  photos: string[];
  onChange: (photos: string[]) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [denied, setDenied] = useState(false);
  // Huecos vacíos hasta el mínimo: se ve cuántas fotos faltan. Solo el primero añade.
  const missing = Math.max(DATING_PHOTOS_MIN - photos.length - 1, 0);
  const add = useAction(async () => {
    const uploaded = await uploadPickedPhotos(DATING_PHOTOS_MAX - photos.length);
    setDenied(uploaded === null);
    if (uploaded?.length) onChange([...photos, ...uploaded.map((m) => m.id)]);
  });
  return (
    <View style={{ gap: space[2] }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
        {photos.map((id, i) => (
          <View key={id} style={CELL}>
            <CitasPhoto id={id} label={t('citas.photo', { n: i + 1 })} style={FILL} />
            <View style={{ position: 'absolute', top: space[1], right: space[1] }}>
              <IconButton
                icon="cerrar"
                label={t('citas.removePhoto', { n: i + 1 })}
                onPress={() => onChange(photos.filter((p) => p !== id))}
              />
            </View>
          </View>
        ))}
        {photos.length < DATING_PHOTOS_MAX ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('citas.addPhoto')}
            onPress={add.busy ? undefined : () => void add.run()}
            style={[CELL, EMPTY, { borderStyle: 'dashed', borderColor: colors.borderStrong }]}
          >
            <Icon name="anadir" />
          </Pressable>
        ) : null}
        {Array.from({ length: missing }, (_, i) => (
          <View
            key={i}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[CELL, EMPTY, { borderColor: colors.border, backgroundColor: colors.surface1 }]}
          >
            <Text variant="caption" tone="inkSubtle">
              {photos.length + i + 2}
            </Text>
          </View>
        ))}
      </View>
      {denied ? <Text tone="inkMuted">{t('citas.photoPermission')}</Text> : null}
      {add.error ? <Text tone="danger">{t('citas.uploadFailed')}</Text> : null}
    </View>
  );
}
