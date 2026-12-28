import { Button, StatusText, IconButton, Text, size, space, type IconName } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import type { ActiveCall, CallManager } from '@/calls/manager';

/** La otra persona, en grande: es lo único que hay que ver en una llamada de voz. */
export const CALL_AVATAR = size.avatarLg * 1.5;

/** Los cuatro botones van siempre en una fila: el nombre de debajo crece hasta donde cabe. */
const CAPTION_SCALE = 1.4;

/** Botón de la llamada con su nombre debajo. El lector de pantalla lee el nombre completo del botón. */
export function CallButton({
  icon,
  label,
  caption,
  onPress,
  filled,
  active,
  tone,
}: {
  icon: IconName;
  label: string;
  caption: string;
  onPress?: () => void;
  filled?: boolean;
  /** Encendido: el dibujo va relleno sobre el color contrario, para verlo de un vistazo. */
  active?: boolean;
  tone?: 'brand' | 'danger';
}) {
  return (
    <View style={{ flex: 1, alignItems: 'center', gap: space[1] }}>
      <IconButton
        icon={icon}
        label={label}
        filled={filled}
        tone={active ? 'ink' : tone}
        large
        onPress={onPress}
      />
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Text
          variant="caption"
          tone="inkMuted"
          numberOfLines={1}
          adjustsFontSizeToFit
          maxFontSizeMultiplier={CAPTION_SCALE}
        >
          {caption}
        </Text>
      </View>
    </View>
  );
}

/** Botones de la llamada: silenciar, cámara, altavoz y colgar (m-msg-llamada, m-msg-videollamada). */
export function CallControls({ calls, call }: { calls: CallManager; call: ActiveCall }) {
  const { t } = useTranslation();
  const act = useAction((run: () => Promise<void>) => run());
  const press = (run: () => Promise<void>) => (act.busy ? undefined : () => void act.run(run));
  return (
    <View style={{ gap: space[2] }}>
      <StatusText align="center" message={act.error ? t('calls.controlFailed') : null} />
      {call.cameraOn ? (
        <Button
          label={t('calls.flipCamera')}
          variant="secondary"
          small
          centered
          onPress={press(() => calls.switchCamera())}
        />
      ) : null}
      <View style={{ flexDirection: 'row' }}>
        <CallButton
          icon={call.muted ? 'silencio' : 'microfono'}
          label={call.muted ? t('calls.unmute') : t('calls.mute')}
          caption={call.muted ? t('calls.short.unmute') : t('calls.short.mute')}
          filled
          active={call.muted}
          onPress={press(() => calls.toggleMute())}
        />
        <CallButton
          icon="video"
          label={call.cameraOn ? t('calls.cameraOff') : t('calls.cameraOn')}
          caption={t('calls.short.video')}
          filled
          active={call.cameraOn}
          onPress={press(() => calls.toggleCamera())}
        />
        {/* También con vídeo: al encender la cámara en una llamada de voz se sigue por el auricular. */}
        <CallButton
          icon="altavoz"
          label={call.speakerOn ? t('calls.speakerOff') : t('calls.speakerOn')}
          caption={t('calls.short.speaker')}
          filled
          active={call.speakerOn}
          onPress={press(() => calls.toggleSpeaker())}
        />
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
