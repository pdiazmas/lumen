import {
  Dot,
  Icon,
  Logo,
  Text,
  fontFamily,
  radius,
  space,
  useTheme,
  type AnyIconName,
  type IconName,
} from '@lumen/ui';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Fragment, useState } from 'react';

export interface NavItem<I extends AnyIconName = IconName> {
  key: string;
  label: string;
  icon: I;
  /** Tiene algo sin ver: se marca con un punto y esto es lo que dice el lector de pantalla. */
  spoken?: string;
}

/** Las secciones del pilar abierto, colgadas de él: en ordenador no hay pestañas arriba. */
export interface NavSections {
  items: NavItem<AnyIconName>[];
  active: string | undefined;
  onSelect: (href: string) => void;
}

function NavLink({
  item,
  active,
  nested,
  onPress,
}: {
  item: NavItem<AnyIconName>;
  active: boolean;
  /** Cuelga del enlace de encima. */
  nested?: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={item.spoken ?? item.label}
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
          paddingLeft: nested ? space[8] : space[3],
          paddingRight: space[3],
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
      <View>
        <Icon name={item.icon} tone={active ? 'ink' : 'inkMuted'} strokeWidth={active ? 2.4 : 2} />
        {item.spoken ? <Dot style={{ top: -2, right: -2 }} /> : null}
      </View>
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
  sections,
  account,
  accountTitle,
  active,
  onSelect,
  label,
}: {
  pillars: NavItem[];
  sections: NavSections;
  account: NavItem[];
  accountTitle: string;
  active: string;
  onSelect: (key: string) => void;
  label: string;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      accessibilityRole="navigation"
      accessibilityLabel={label}
      style={{
        width: 248,
        flexGrow: 0,
        borderRightWidth: 1,
        borderRightColor: colors.border,
        backgroundColor: colors.surface0,
      }}
      contentContainerStyle={{
        paddingHorizontal: space[4],
        paddingTop: insets.top + space[6],
        paddingBottom: insets.bottom + space[6],
        gap: space[1],
      }}
    >
      <View style={{ paddingHorizontal: space[3], paddingBottom: space[6] }}>
        <Logo height={26} />
      </View>
      {pillars.map((i) => (
        <Fragment key={i.key}>
          <NavLink item={i} active={i.key === active} onPress={() => onSelect(i.key)} />
          {i.key === active
            ? sections.items.map((s) => (
                <NavLink
                  key={s.key}
                  item={s}
                  nested
                  active={s.key === sections.active}
                  onPress={() => sections.onSelect(s.key)}
                />
              ))
            : null}
        </Fragment>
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
    </ScrollView>
  );
}
