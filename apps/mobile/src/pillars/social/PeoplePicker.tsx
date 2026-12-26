import { Avatar, Icon, Text, TextField, space, useTheme } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { LoadError } from '@/shell/LoadError';
import { Loading } from '@/shell/Loading';
import { LoadMore } from '@/shell/LoadMore';
import { useSession } from '@/state/session';
import type { PeopleList } from './api';
import { MediaImage } from './MediaImage';
import { nameOf } from './profileName';
import { usePeople } from './usePeople';

/** Elegir entre la gente que sigues o que te sigue, con búsqueda: compartir, coautores, invitar. */
export function PeoplePicker({
  selected,
  onChange,
  max,
  list = 'seguidos',
  except = [],
}: {
  selected: string[];
  onChange: (selected: string[]) => void;
  max?: number;
  /** De qué lista se elige; para invitar a un evento, de quienes te siguen. */
  list?: PeopleList;
  /** Quienes ya están: no se ofrecen. */
  except?: string[];
}) {
  const { t } = useTranslation();
  const me = useSession((s) => s.account?.id ?? '');
  const [query, setQuery] = useState('');
  const paged = usePeople(me, list, query);
  const { items, loaded, failed, reload } = paged;
  const people = items.filter((p) => !except.includes(p.accountId));
  const { colors } = useTheme();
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
        maxLength={40}
      />
      {failed ? <LoadError onRetry={reload} /> : null}
      {!loaded && !failed ? <Loading /> : null}
      {loaded && !people.length ? (
        <Text tone="inkMuted">
          {t(
            query.trim()
              ? 'social.noResults'
              : list === 'seguidos'
                ? 'social.noFollowingMine'
                : except.length
                  ? 'social.nobodyLeft'
                  : 'social.noFollowers',
          )}
        </Text>
      ) : null}
      {/* Rejilla de cuatro por fila, con una marca en quien está elegido. */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: space[3] }}>
        {people.map((p) => {
          const on = selected.includes(p.accountId);
          return (
            <Pressable
              key={p.accountId}
              accessibilityRole="button"
              accessibilityLabel={nameOf(p)}
              accessibilityState={{ selected: on }}
              onPress={() => toggle(p.accountId)}
              style={{ alignItems: 'center', gap: space[1], width: '25%' }}
            >
              <View>
                <Avatar
                  name={nameOf(p)}
                  size={58}
                  photo={p.photo ? <MediaImage id={p.photo} poster style={{ flex: 1 }} /> : null}
                />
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
                      backgroundColor: colors.brand,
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
      <LoadMore {...paged} />
    </>
  );
}
