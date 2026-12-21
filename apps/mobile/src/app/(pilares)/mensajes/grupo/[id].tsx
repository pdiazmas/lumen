import type { GroupSettings } from '@lumen/contracts';
import { Avatar, Badge, Button, ListItem, Sheet, Switch, Text, TextField, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { MessagingFallback } from '@/features/messaging/MessagingGate';
import { PeopleSearch } from '@/features/messaging/PeopleSearch';
import { useNames } from '@/features/messaging/RichContent';
import { useChatParams } from '@/features/messaging/useChatParams';
import { canAdd, canRename, isAdmin, memberIds } from '@/messaging/groups';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessaging, useMessagingData } from '@/messaging/state';
import type { GroupRecord } from '@/messaging/store';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useSession } from '@/state/session';

interface Props {
  runtime: MessagingRuntime;
  group: GroupRecord;
}

/** Acciones de un administrador sobre otro miembro. */
function MemberSheet({
  runtime,
  group,
  memberId,
  name,
  onClose,
}: Props & { memberId: string; name: string; onClose: () => void }) {
  const { t } = useTranslation();
  const admin = isAdmin(group, memberId);
  const update = useAction((change: Parameters<MessagingRuntime['updateGroup']>[1]) =>
    runtime.updateGroup(group.id, change).then(onClose),
  );
  const setRole = (role: 'admin' | 'member') =>
    update.run((g) => ({
      ...g,
      members: g.members.map((m) => (m.accountId === memberId ? { ...m, role } : m)),
    }));
  return (
    <Sheet visible title={name} onClose={onClose}>
      <View>
        <ListItem
          title={admin ? t('messages.removeAdmin') : t('messages.makeAdmin')}
          onPress={() => void setRole(admin ? 'member' : 'admin')}
        />
        <ListItem
          title={t('messages.removeMember')}
          last
          onPress={() =>
            void update.run((g) => ({
              ...g,
              members: g.members.filter((m) => m.accountId !== memberId),
            }))
          }
        />
      </View>
      {update.error ? <Text tone="danger">{t('messages.groupFailed')}</Text> : null}
    </Sheet>
  );
}

function Members({ runtime, group }: Props) {
  const { t } = useTranslation();
  const ids = memberIds(group);
  const names = useNames(ids);
  // En la lista se lee «Tú», pero el avatar lleva las iniciales del nombre propio.
  const myName = useSession((s) => s.account?.displayName ?? s.account?.username);
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const add = useAction((accountId: string) =>
    runtime.updateGroup(group.id, (g) => ({
      ...g,
      members: [...g.members, { accountId, role: 'member' }],
    })),
  );
  const iAmAdmin = isAdmin(group, runtime.accountId);
  return (
    <>
      <ListSection title={t('messages.members')}>
        <View>
          {ids.map((id, i) => (
            <ListItem
              key={id}
              leading={
                <Avatar name={(id === runtime.accountId ? myName : names[i]) ?? names[i] ?? ''} />
              }
              title={names[i] ?? ''}
              subtitle={group.labels[id]}
              trailing={isAdmin(group, id) ? <Badge label={t('messages.admin')} /> : undefined}
              last={i === ids.length - 1 && !canAdd(group, runtime.accountId)}
              onPress={iAmAdmin && id !== runtime.accountId ? () => setSelected(id) : undefined}
            />
          ))}
          {canAdd(group, runtime.accountId) ? (
            <ListItem
              icon="anadir"
              title={t('messages.addPeople')}
              last
              onPress={() => setAdding(!adding)}
            />
          ) : null}
        </View>
      </ListSection>
      {adding ? (
        <PeopleSearch exclude={ids} onChoose={(p) => void add.run(p.accountId)} autoFocus />
      ) : null}
      {add.error ? <Text tone="danger">{t('messages.groupFailed')}</Text> : null}
      {selected ? (
        <MemberSheet
          runtime={runtime}
          group={group}
          memberId={selected}
          name={names[ids.indexOf(selected)] ?? ''}
          onClose={() => setSelected(null)}
        />
      ) : null}
    </>
  );
}

function Settings({ runtime, group }: Props) {
  const { t } = useTranslation();
  const [label, setLabel] = useState(group.labels[runtime.accountId] ?? '');
  const [name, setName] = useState(group.name);
  const save = useAction((call: () => Promise<void>) => call());
  const setSetting = (key: keyof GroupSettings, value: boolean) =>
    save.run(() =>
      runtime.updateGroup(group.id, (g) => ({ ...g, settings: { ...g.settings, [key]: value } })),
    );
  const permissions: (keyof GroupSettings)[] = [
    'onlyAdminsSend',
    'onlyAdminsAdd',
    'onlyAdminsEdit',
  ];
  return (
    <>
      <ListSection title={t('messages.groupSettings')}>
        <View style={{ gap: space[2] }}>
          {canRename(group, runtime.accountId) ? (
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space[2] }}>
              <View style={{ flex: 1 }}>
                <TextField
                  label={t('messages.rename')}
                  value={name}
                  onChangeText={setName}
                  maxLength={100}
                />
              </View>
              <Button
                label={t('messages.save')}
                small
                variant="secondary"
                onPress={() =>
                  void save.run(() =>
                    runtime.updateGroup(group.id, (g) => ({ ...g, name: name.trim() })),
                  )
                }
              />
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space[2] }}>
            <View style={{ flex: 1 }}>
              <TextField
                label={t('messages.yourLabel')}
                value={label}
                onChangeText={setLabel}
                maxLength={30}
              />
            </View>
            <Button
              label={t('messages.save')}
              small
              variant="secondary"
              onPress={() =>
                void save.run(() => runtime.setGroupLabel(group.id, label.trim() || null))
              }
            />
          </View>
        </View>
      </ListSection>
      {isAdmin(group, runtime.accountId) ? (
        <ListSection title={t('messages.permissions')}>
          <View>
            {permissions.map((key, i) => (
              <Switch
                key={key}
                label={t(`messages.${key}`)}
                value={group.settings[key]}
                onChange={(v) => void setSetting(key, v)}
                last={i === permissions.length - 1}
              />
            ))}
          </View>
        </ListSection>
      ) : null}
      {save.error ? <Text tone="danger">{t('messages.groupFailed')}</Text> : null}
    </>
  );
}

function GroupInfo({ runtime, group }: Props) {
  const { t } = useTranslation();
  const readTimer = useCallback(
    async (r: MessagingRuntime) => (await r.chat(group.id)).timer,
    [group.id],
  );
  const timer = useMessagingData(readTimer);
  const leave = useAction(async () => {
    await runtime.leaveGroup(group.id);
    router.back();
  });
  // Salir no se deshace: va al final, no fijo al pie, y se confirma.
  const [confirmingLeave, setConfirmingLeave] = useState(false);
  return (
    <Screen header={<ScreenHeader title={t('messages.groupInfo')} leading={<BackButton />} />}>
      <View style={{ alignItems: 'center', gap: space[1] }}>
        <Avatar name={group.name} large />
        <Text variant="titleMd">{group.name}</Text>
        <Text tone="inkMuted">{t('messages.membersCount', { count: group.members.length })}</Text>
        {group.left ? <Text tone="inkMuted">{t('messages.youLeft')}</Text> : null}
      </View>
      <Members runtime={runtime} group={group} />
      <ListItem
        title={t('messages.disappearing')}
        trailing={<Text tone="inkMuted">{t(`messages.timers.${timer ?? 'off'}`)}</Text>}
        chevron
        last
        onPress={() =>
          router.push({
            pathname: '/mensajes/temporales/[id]',
            params: { id: group.id, modo: group.mode },
          })
        }
      />
      {group.left ? null : <Settings runtime={runtime} group={group} />}
      {group.left ? null : (
        <Button
          label={t('messages.leaveGroup')}
          variant="secondary"
          block
          onPress={() => setConfirmingLeave(true)}
        />
      )}
      <Sheet
        visible={confirmingLeave}
        title={t('messages.leaveGroupConfirm')}
        onClose={() => setConfirmingLeave(false)}
      >
        <Text tone="inkMuted">{t('messages.leaveGroupConfirmText')}</Text>
        <Button
          label={t('messages.leaveGroup')}
          variant="danger"
          block
          loading={leave.busy}
          onPress={() => void leave.run()}
        />
        <Button
          label={t('common.cancel')}
          variant="ghost"
          block
          onPress={() => setConfirmingLeave(false)}
        />
      </Sheet>
    </Screen>
  );
}

/** Info del grupo (m-msg-grupo-info, MSG-02 y MSG-03): miembros, etiquetas, permisos y salir. */
export default function InfoGrupo() {
  const { t } = useTranslation();
  const { peerId } = useChatParams();
  const runtime = useMessaging((s) => s.runtime);
  const read = useCallback(
    (r: MessagingRuntime) => (peerId ? r.group(peerId) : Promise.resolve(null)),
    [peerId],
  );
  const group = useMessagingData(read);
  if (runtime && group) return <GroupInfo runtime={runtime} group={group} />;
  return <MessagingFallback title={t('messages.groupInfo')} />;
}
