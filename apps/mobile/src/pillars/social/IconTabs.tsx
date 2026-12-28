import { Icon, useTabProps, useTheme, type AnyIconName } from '@lumen/ui';
import { Pressable, StyleSheet, View } from 'react-native';
import { useScreenMargin } from '@/shell/Screen';

interface IconTab<K extends string> {
  key: K;
  icon: AnyIconName;
  label: string;
}

/** Pestañas de iconos subrayadas, de borde a borde (rejilla del perfil), como en Órbita. */
export function IconTabs<K extends string>({
  tabs,
  active,
  onChange,
}: {
  tabs: IconTab<K>[];
  active: K;
  onChange: (key: K) => void;
}) {
  const { colors } = useTheme();
  const tabProps = useTabProps(tabs.length);
  const margin = useScreenMargin();
  return (
    <View
      accessibilityRole="tablist"
      style={{
        flexDirection: 'row',
        marginHorizontal: -margin,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: colors.border,
      }}
    >
      {tabs.map((tab, index) => {
        const on = tab.key === active;
        return (
          <Pressable
            key={tab.key}
            {...tabProps(tab.label, on, index)}
            onPress={() => onChange(tab.key)}
            style={{
              flex: 1,
              height: 46,
              alignItems: 'center',
              justifyContent: 'center',
              borderBottomWidth: 1.5,
              borderBottomColor: on ? colors.ink : 'transparent',
            }}
          >
            <Icon name={tab.icon} size={22} tone={on ? 'ink' : 'inkMuted'} />
          </Pressable>
        );
      })}
    </View>
  );
}
