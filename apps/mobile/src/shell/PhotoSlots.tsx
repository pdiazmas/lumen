import { Icon, IconButton, StatusText, Text, radius, space, useTheme } from '@lumen/ui';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { useAction } from '@/api/useAction';
import { encodePhoto, pickPhotos } from '@/media/photos';
import { AuthedImage } from '@/media/AuthedImage';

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

/**
 * Elige fotos en la galería, las limpia en el móvil y las sube (el servidor las limpia otra vez). Cada
 * una se entrega en cuanto sube: si falla la siguiente, no hay que repetir las anteriores.
 */
export async function uploadPickedPhotos<T>(
  limit: number,
  upload: (photo: Blob) => Promise<T>,
  onUploaded: (uploaded: T) => void,
): Promise<void> {
  for (const photo of await pickPhotos(limit)) onUploaded(await upload(await encodePhoto(photo)));
}

/** Fotos que se suben para algo propio (un perfil, un producto), en orden y con su mínimo y máximo. */
export function PhotoSlots({
  photos,
  min = 1,
  max,
  url,
  upload,
  onChange,
  onBusy,
}: {
  photos: string[];
  min?: number;
  max: number;
  /** Dirección de una foto ya subida. */
  url: (id: string) => string;
  upload: (photo: Blob) => Promise<{ id: string }>;
  onChange: (photos: string[]) => void;
  /** Está subiendo alguna: guardar ahora la dejaría fuera. */
  onBusy?: (busy: boolean) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  // Tres columnas exactas con su separación: el ancho se mide para que los márgenes queden iguales.
  const [width, setWidth] = useState(0);
  const cellWidth = width ? (width - GAP * (COLUMNS - 1)) / COLUMNS : '31%';
  const cell = (key: string | number, content: ReactNode) => (
    <View key={key} style={{ width: cellWidth, aspectRatio: 4 / 5 }}>
      {content}
    </View>
  );
  // Huecos vacíos hasta el mínimo: se ve cuántas fotos faltan. Solo el primero añade.
  const missing = Math.max(min - photos.length - 1, 0);
  // Subir tarda: lo nuevo se añade a las fotos que haya al terminar, no a las que había al empezar.
  const latest = useRef(photos);
  useEffect(() => {
    latest.current = photos;
  }, [photos]);
  /** De la última tanda ha subido alguna: si falla, faltan las demás y no todas. */
  const [some, setSome] = useState(false);
  const add = useAction(async () => {
    setSome(false);
    onBusy?.(true);
    try {
      await uploadPickedPhotos(max - photos.length, upload, ({ id }) => {
        latest.current = [...latest.current, id];
        setSome(true);
        onChange(latest.current);
      });
    } finally {
      onBusy?.(false);
    }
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
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('common.photos.one', { n: i + 1 })}
                  accessibilityHint={i ? t('common.photos.makeFirst') : undefined}
                  disabled={!i}
                  onPress={() => onChange([id, ...photos.filter((p) => p !== id)])}
                  style={FILL}
                >
                  <AuthedImage url={url(id)} style={FILL} />
                </Pressable>
                <View style={{ position: 'absolute', top: space[1], right: space[1] }}>
                  <IconButton
                    icon="cerrar"
                    filled
                    label={t('common.photos.remove', { n: i + 1 })}
                    onPress={() => onChange(photos.filter((p) => p !== id))}
                  />
                </View>
              </>,
            ),
          ),
          photos.length < max
            ? cell(
                'add',
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('common.photos.add')}
                  accessibilityState={{ busy: add.busy, disabled: add.busy }}
                  onPress={add.busy ? undefined : () => void add.run()}
                  style={[EMPTY, { borderStyle: 'dashed', borderColor: colors.borderStrong }]}
                >
                  {add.busy ? <ActivityIndicator color={colors.ink} /> : <Icon name="anadir" />}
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
      {photos.length > 1 ? (
        <Text variant="bodySm" tone="inkMuted">
          {t('common.photos.orderHint')}
        </Text>
      ) : null}
      <StatusText
        message={add.error ? t(some ? 'common.photos.someFailed' : 'common.photos.failed') : null}
      />
    </View>
  );
}
