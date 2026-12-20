import { Pressable, View } from 'react-native';
import { useTheme } from '../theme';
import { size } from '../tokens';
import { useFocusRing } from './focus';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export interface TabItem {
  key: string;
  label: string;
  icon: IconName;
}

function Tab({ item, active, onPress }: { item: TabItem; active: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  const { focusProps, focusStyle } = useFocusRing();
  const tone = active ? 'ink' : 'inkSubtle';
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={item.label}
      accessibilityState={{ selected: active }}
      aria-current={active ? 'page' : undefined}
      onPress={onPress}
      testID={`tab-${item.key}`}
      {...focusProps}
      style={[
        { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, minWidth: size.touch },
        focusStyle,
      ]}
    >
      <Icon name={item.icon} tone={tone} strokeWidth={active ? 2.4 : 2} />
      <Text
        variant="caption"
        style={{ fontSize: 11.5, lineHeight: 14, color: active ? colors.ink : colors.inkSubtle }}
      >
        {item.label}
      </Text>
    </Pressable>
  );
}

/** Barra inferior de pilares (TRV-01). Solo recibe los pilares activos (TRV-18). */
export function TabBar({
  items,
  active,
  onSelect,
  bottomInset = 0,
}: {
  items: TabItem[];
  active: string;
  onSelect: (key: string) => void;
  bottomInset?: number;
}) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel="Pilares"
      style={{
        flexDirection: 'row',
        height: size.tabbar + bottomInset,
        paddingBottom: bottomInset,
        backgroundColor: colors.surface0,
        borderTopWidth: 1,
        borderTopColor: colors.border,
      }}
    >
      {items.map((item) => (
        <Tab
          key={item.key}
          item={item}
          active={item.key === active}
          onPress={() => onSelect(item.key)}
        />
      ))}
    </View>
  );
}
