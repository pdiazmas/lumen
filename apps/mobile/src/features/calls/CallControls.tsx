import { ErrorText, IconButton, Text, size, space, type IconName } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import type { ActiveCall, CallManager } from '@/calls/manager';

/** La otra persona, en grande: es lo único que hay que ver en una llamada de voz. */
export const CALL_AVATAR = size.avatarLg * 1.5;

/** Botón de la llamada con su nombre debajo. El lector de pantalla lee el nombre completo del botón. */
export function CallButton({
  icon,
  label,
  caption,
  onPress,
  filled,
  tone,
}: {
  icon: IconName;
  label: string;
  caption: string;
  onPress?: () => void;
  filled?: boolean;
  tone?: 'brand' | 'danger';
}) {
  return (
    <View style={{ alignItems: 'center', minWidth: 72, gap: space[1] }}>
      <IconButton icon={icon} label={label} filled={filled} tone={tone} large onPress={onPress} />
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Text variant="caption" tone="inkMuted">
          {caption}
        </Text>
      </View>
    </View>
  );
}

/** Botones de la llamada: silenciar, cámara, girar y colgar (m-msg-llamada, m-msg-videollamada). */
export function CallControls({ calls, call }: { calls: CallManager; call: ActiveCall }) {
  const { t } = useTranslation();
  const act = useAction((run: () => Promise<void>) => run());
  const press = (run: () => Promise<void>) => (act.busy ? undefined : () => void act.run(run));
  return (
    <View style={{ gap: space[2] }}>
      {act.error ? <ErrorText align="center">{t('calls.controlFailed')}</ErrorText> : null}
      <View style={{ flexDirection: 'row', justifyContent: 'space-evenly' }}>
        <CallButton
          icon={call.muted ? 'silencio' : 'microfono'}
          label={call.muted ? t('calls.unmute') : t('calls.mute')}
          caption={call.muted ? t('calls.short.unmute') : t('calls.short.mute')}
          filled
          onPress={press(() => calls.toggleMute())}
        />
        <CallButton
          icon="video"
          label={call.cameraOn ? t('calls.cameraOff') : t('calls.cameraOn')}
          caption={t('calls.short.video')}
          filled
          onPress={press(() => calls.toggleCamera())}
        />
        {call.cameraOn ? (
          <CallButton
            icon="girar"
            label={t('calls.flipCamera')}
            caption={t('calls.short.flip')}
            filled
            onPress={press(() => calls.switchCamera())}
          />
        ) : null}
        {/* Colgar nunca espera a otro botón: la cámara puede estar pidiendo permiso. */}
        <CallButton
          icon="colgar"
          label={t('calls.hangUp')}
          caption={t('calls.hangUp')}
          tone="danger"
          onPress={() => void calls.hangUp()}
        />
      </View>
    </View>
  );
}
