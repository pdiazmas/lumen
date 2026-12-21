import { DATING_PHOTOS_MAX, DATING_PHOTOS_MIN, type DatingMedia } from '@lumen/contracts';
import { Icon, IconButton, Text, radius, space, useTheme } from '@lumen/ui';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { useAction } from '@/api/useAction';
import { encodePhoto, pickPhotos } from '@/media/photos';
import { citasApi } from './api';
import { CitasPhoto } from './CitasMedia';

const COLUMNS = 3;
const GAP = space[2];
/** La foto llena su casilla. */
const FILL = { width: '100%', height: '100%', borderRadius: radius.md } as const;
const EMPTY = {
  ...FILL,
  alignItems: 'center',
  justifyContent: 'center',
  borderWidth: 1,
} as const;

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
  // Tres columnas exactas con su separación: el ancho se mide para que los márgenes queden iguales.
  const [width, setWidth] = useState(0);
  const cellWidth = width ? (width - GAP * (COLUMNS - 1)) / COLUMNS : '31%';
  const cell = (key: string | number, content: ReactNode) => (
    <View key={key} style={{ width: cellWidth, aspectRatio: 4 / 5 }}>
      {content}
    </View>
  );
  // Huecos vacíos hasta el mínimo: se ve cuántas fotos faltan. Solo el primero añade.
  const missing = Math.max(DATING_PHOTOS_MIN - photos.length - 1, 0);
  const add = useAction(async () => {
    const uploaded = await uploadPickedPhotos(DATING_PHOTOS_MAX - photos.length);
    setDenied(uploaded === null);
    if (uploaded?.length) onChange([...photos, ...uploaded.map((m) => m.id)]);
  });
  return (
    <View style={{ gap: space[2] }}>
      <View
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP }}
      >
        {[
          ...photos.map((id, i) =>
            cell(
              id,
              <>
                <CitasPhoto id={id} label={t('citas.photo', { n: i + 1 })} style={FILL} />
                <View style={{ position: 'absolute', top: space[1], right: space[1] }}>
                  <IconButton
                    icon="cerrar"
                    label={t('citas.removePhoto', { n: i + 1 })}
                    onPress={() => onChange(photos.filter((p) => p !== id))}
                  />
                </View>
              </>,
            ),
          ),
          photos.length < DATING_PHOTOS_MAX
            ? cell(
                'add',
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('citas.addPhoto')}
                  onPress={add.busy ? undefined : () => void add.run()}
                  style={[EMPTY, { borderStyle: 'dashed', borderColor: colors.borderStrong }]}
                >
                  <Icon name="anadir" />
                </Pressable>,
              )
            : null,
          ...Array.from({ length: missing }, (_, i) =>
            cell(
              i,
              <View
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={[EMPTY, { borderColor: colors.border, backgroundColor: colors.surface1 }]}
              >
                <Text variant="caption" tone="inkSubtle">
                  {photos.length + i + 2}
                </Text>
              </View>,
            ),
          ),
        ]}
      </View>
      {denied ? <Text tone="inkMuted">{t('citas.photoPermission')}</Text> : null}
      {add.error ? <Text tone="danger">{t('citas.uploadFailed')}</Text> : null}
    </View>
  );
}
