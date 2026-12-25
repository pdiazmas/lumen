import { Button, Text, space } from '@lumen/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';

/**
 * Pantalla de edición: volver arriba y «Guardar» fijo al pie. El pie está siempre, para que el
 * formulario no salte ni aparezca un botón bajo el dedo; sin cambios (`changed`), «Guardar» sale
 * apagado.
 */
export function EditScreen({
  title,
  save,
  canSave = true,
  changed = true,
  saveLabel,
  missing,
  hint,
  children,
}: {
  title: string;
  save: {
    run: () => Promise<void>;
    busy: boolean;
    error: string | null;
    errorCode?: string | null;
  };
  canSave?: boolean;
  changed?: boolean;
  /** Si guardar es otra cosa («Publicar»), el botón lo dice. */
  saveLabel?: string;
  /** Lo que se iba a editar no existe o no es de esta cuenta: «no encontrado» en vez del formulario. */
  missing?: boolean;
  /** Qué falta para poder guardar: un botón apagado sin motivo no deja seguir. */
  hint?: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <Screen
      missing={missing}
      header={<ScreenHeader title={title} leading={<BackButton />} />}
      footer={
        <View style={{ gap: space[2] }}>
          {save.error ? (
            // Si se sabe qué ha pasado, se dice: «no se ha podido guardar» solo invita a repetir.
            <Text tone="danger" accessibilityLiveRegion="polite">
              {save.error === t('errors.generic') ? t('common.saveFailed') : save.error}
            </Text>
          ) : null}
          {hint ? (
            <Text variant="bodySm" tone="inkMuted">
              {hint}
            </Text>
          ) : null}
          <Button
            label={saveLabel ?? t('common.save')}
            block
            loading={save.busy}
            onPress={canSave && changed && !save.busy ? () => void save.run() : undefined}
          />
        </View>
      }
    >
      {children}
    </Screen>
  );
}
