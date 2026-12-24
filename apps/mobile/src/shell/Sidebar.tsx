import { Icon, Logo, Text, fontFamily, radius, space, useTheme, type IconName } from '@lumen/ui';
import { Pressable, View } from 'react-native';
import { useState } from 'react';

export interface NavItem {
  key: string;
  label: string;
  icon: IconName;
}

function NavLink({
  item,
  active,
  onPress,
}: {
  item: NavItem;
  active: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={item.label}
      aria-current={active ? 'page' : undefined}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      testID={`nav-${item.key}`}
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[3],
          minHeight: 44,
          paddingHorizontal: space[3],
          borderRadius: radius.md,
          backgroundColor: active ? colors.surface1 : 'transparent',
        },
        focused
          ? ({
              outlineColor: colors.focus,
              outlineWidth: 2,
              outlineStyle: 'solid',
              outlineOffset: 2,
            } as object)
          : null,
      ]}
    >
      <Icon name={item.icon} tone={active ? 'ink' : 'inkMuted'} strokeWidth={active ? 2.4 : 2} />
      <Text
        variant="label"
        style={{
          color: active ? colors.ink : colors.inkMuted,
          fontFamily: fontFamily('sans', active ? '600' : '500'),
        }}
      >
        {item.label}
      </Text>
    </Pressable>
  );
}

/** Barra lateral de ordenador (diseños d-*): pilares activos y, debajo, la cuenta. */
export function Sidebar({
  pillars,
  account,
  accountTitle,
  active,
  onSelect,
  label,
}: {
  pillars: NavItem[];
  account: NavItem[];
  accountTitle: string;
  active: string;
  onSelect: (key: string) => void;
  label: string;
}) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityRole="navigation"
      accessibilityLabel={label}
      style={{
        width: 248,
        borderRightWidth: 1,
        borderRightColor: colors.border,
        paddingHorizontal: space[4],
        paddingVertical: space[6],
        gap: space[1],
        backgroundColor: colors.surface0,
      }}
    >
      <View style={{ paddingHorizontal: space[3], paddingBottom: space[6] }}>
        <Logo height={26} />
      </View>
      {pillars.map((i) => (
        <NavLink key={i.key} item={i} active={i.key === active} onPress={() => onSelect(i.key)} />
      ))}
      <Text
        variant="bodySm"
        tone="inkMuted"
        style={{
          paddingHorizontal: space[3],
          paddingTop: space[6],
          paddingBottom: space[2],
          fontFamily: fontFamily('sans', '600'),
        }}
      >
        {accountTitle}
      </Text>
      {account.map((i) => (
        <NavLink key={i.key} item={i} active={i.key === active} onPress={() => onSelect(i.key)} />
      ))}
    </View>
  );
}
