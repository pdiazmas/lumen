import type { SocialPerson } from '@lumen/contracts';
import { Avatar, Icon, Text, TextField, space, useTheme } from '@lumen/ui';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View } from 'react-native';
import { useResource } from '@/api/useResource';
import { useSession } from '@/state/session';
import { socialApi, type PeopleList } from './api';
import { nameOf } from './profileName';

/** Elegir entre la gente que sigues o que te sigue, con búsqueda: compartir, coautores, invitar. */
export function PeoplePicker({
  selected,
  onChange,
  max,
  list = 'seguidos',
}: {
  selected: string[];
  onChange: (selected: string[]) => void;
  max?: number;
  /** De qué lista se elige; para invitar a un evento, de quienes te siguen. */
  list?: PeopleList;
}) {
  const { t } = useTranslation();
  const me = useSession((s) => s.account?.id ?? '');
  const load = useCallback(() => socialApi.people(me, list), [me, list]);
  const { data } = useResource(load);
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase().replace(/^@/, '');
  const people = (data?.people ?? []).filter(
    (p: SocialPerson) => p.username.includes(q) || (p.displayName ?? '').toLowerCase().includes(q),
  );
  const { skin, colors } = useTheme();
  const toggle = (id: string) => {
    if (selected.includes(id)) return onChange(selected.filter((x) => x !== id));
    if (max === undefined || selected.length < max) onChange([...selected, id]);
  };
  return (
    <>
      <TextField
        label={t('social.searchPeople')}
        search
        value={query}
        onChangeText={setQuery}
        autoCapitalize="none"
      />
      {skin ? (
        // Rejilla de cuatro por fila, con una marca en quien está elegido.
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: space[3] }}>
          {people.map((p) => {
            const on = selected.includes(p.accountId);
            return (
              <Pressable
                key={p.accountId}
                accessibilityRole="checkbox"
                accessibilityLabel={nameOf(p)}
                accessibilityState={{ checked: on }}
                onPress={() => toggle(p.accountId)}
                style={{ alignItems: 'center', gap: space[1], width: '25%' }}
              >
                <View>
                  <Avatar name={nameOf(p)} size={58} />
                  {on ? (
                    <View
                      style={{
                        position: 'absolute',
                        right: -2,
                        bottom: -2,
                        width: 22,
                        height: 22,
                        borderRadius: 11,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: skin.primary,
                        borderWidth: 2,
                        borderColor: colors.surface1,
                      }}
                    >
                      <Icon name="confirmar" size={12} color={colors.brandInk} strokeWidth={3} />
                    </View>
                  ) : null}
                </View>
                <Text variant="caption" numberOfLines={1}>
                  {p.username}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : (
        <ScrollView
          horizontal
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: space[3] }}
        >
          {people.map((p) => (
            <Pressable
              key={p.accountId}
              accessibilityRole="checkbox"
              accessibilityLabel={nameOf(p)}
              accessibilityState={{ checked: selected.includes(p.accountId) }}
              onPress={() => toggle(p.accountId)}
              style={{ alignItems: 'center', gap: space[1], width: 64 }}
            >
              <Avatar name={nameOf(p)} story={selected.includes(p.accountId)} />
              <Text variant="bodySm" numberOfLines={1}>
                {p.displayName?.split(' ')[0] ?? p.username}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
    </>
  );
}
