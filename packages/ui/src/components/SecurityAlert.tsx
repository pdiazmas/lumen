import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useAnnouncement } from './StatusText';
import { useTheme } from '../theme';
import { radius, space } from '../tokens';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export type AlertTone = 'warning' | 'danger' | 'info' | 'success';

export interface SecurityAlertProps {
  title: string;
  text: string;
  tone?: AlertTone;
  icon?: IconName;
  actions?: ReactNode;
}

/** Aviso de seguridad visible: sesión nueva, destinatario nuevo, fraude probable… */
export function SecurityAlert({
  title,
  text,
  tone = 'warning',
  icon,
  actions,
}: SecurityAlertProps) {
  const { colors } = useTheme();
  // Tras una pregunta no va otro punto.
  const spoken = `${title}${/[.?!…]$/.test(title) ? '' : '.'} ${text}`;
  // Lo que solo informa (o ya estaba bien) no interrumpe a quien escucha la pantalla.
  useAnnouncement(tone === 'warning' || tone === 'danger' ? spoken : null);
  const bg = {
    warning: colors.warningSoft,
    danger: colors.dangerSoft,
    // Un aviso que solo informa no lleva color: el color se guarda para lo que pide atención.
    info: colors.surface1,
    success: colors.successSoft,
  }[tone];
  const defaultIcon: Record<AlertTone, IconName> = {
    warning: 'alerta',
    danger: 'escudo-alerta',
    info: 'notificacion',
    success: 'confirmar',
  };
  return (
    <View
      accessible={!actions}
      accessibilityLabel={actions ? undefined : spoken}
      accessibilityRole={tone === 'danger' ? 'alert' : 'summary'}
      accessibilityLiveRegion={tone === 'danger' ? 'assertive' : 'polite'}
      style={{
        flexDirection: 'row',
        gap: space[3],
        padding: space[4],
        borderRadius: radius.lg,
        backgroundColor: bg,
      }}
    >
      <Icon name={icon ?? defaultIcon[tone]} tone={tone === 'info' ? 'ink' : tone} />
      <View style={{ flex: 1 }}>
        {/* Con botones, el aviso se lee de una vez y ellos aparte. */}
        <View
          accessible={!!actions}
          accessibilityLabel={actions ? spoken : undefined}
          style={{ gap: 2 }}
        >
          <Text variant="label">{title}</Text>
          <Text variant="bodySm">{text}</Text>
        </View>
        {actions ? (
          <View
            style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2], marginTop: space[3] }}
          >
            {actions}
          </View>
        ) : null}
      </View>
    </View>
  );
}
