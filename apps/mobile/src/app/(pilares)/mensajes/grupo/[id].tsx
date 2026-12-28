import type { GroupSettings } from '@lumen/contracts';
import {
  Avatar,
  Badge,
  Button,
  ListItem,
  Sheet,
  Switch,
  StatusText,
  Text,
  TextField,
  space,
} from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { HiddenChatSwitch } from '@/features/messaging/HiddenChatSwitch';
import { HiddenGate } from '@/features/messaging/HiddenGate';
import { MessagingFallback, MissingScreen } from '@/features/messaging/MessagingGate';
import { PeopleSearch } from '@/features/messaging/PeopleSearch';
import { useNames } from '@/features/messaging/RichContent';
import { useChatParams } from '@/features/messaging/useChatParams';
import { canAdd, canRename, isAdmin, memberIds } from '@/messaging/groups';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessaging, useMessagingData } from '@/messaging/state';
import type { GroupRecord } from '@/messaging/store';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useSession } from '@/state/session';

interface Props {
  runtime: MessagingRuntime;
  group: GroupRecord;
}

/** Escribir a otro miembro, ver su ficha y, para quien administra, cambiar su papel o quitarlo. */
function MemberSheet({
  runtime,
  group,
  memberId,
  name,
  onClose,
}: Props & { memberId: string; name: string; onClose: () => void }) {
  const { t } = useTranslation();
  const admin = isAdmin(group, memberId);
  const iAmAdmin = !group.left && isAdmin(group, runtime.accountId);
  // En la misma hoja: iOS no abre una mientras se cierra otra (R4B-03).
  const [removing, setRemoving] = useState(false);
  const open = (pathname: '/mensajes/[id]' | '/mensajes/contacto/[id]') => () => {
    onClose();
    router.push({ pathname, params: { id: memberId, modo: group.mode } });
  };
  const update = useAction((change: Parameters<MessagingRuntime['updateGroup']>[1]) =>
    runtime.updateGroup(group.id, change).then(onClose),
  );
  const setRole = (role: 'admin' | 'member') =>
    update.run((g) => ({
      ...g,
      members: g.members.map((m) => (m.accountId === memberId ? { ...m, role } : m)),
    }));
  if (removing)
    return (
      <Sheet
        visible
        title={t('messages.removeConfirm', { name })}
        onClose={onClose}
        busy={update.busy}
      >
        <Text tone="inkMuted">{t('messages.removeConfirmText')}</Text>
        <StatusText message={update.error ? t('messages.groupFailed') : null} />
        <Button
          label={t('messages.removeMember')}
          variant="danger"
          block
          loading={update.busy}
          onPress={() =>
            void update.run((g) => ({
              ...g,
              members: g.members.filter((m) => m.accountId !== memberId),
            }))
          }
        />
        <Button label={t('common.cancel')} variant="ghost" block onPress={onClose} />
      </Sheet>
    );
  return (
    <Sheet visible title={name} onClose={onClose}>
      <View>
        <ListItem icon="chat" title={t('messages.write')} onPress={open('/mensajes/[id]')} />
        <ListItem
          icon="perfil"
          title={t('messages.contactInfo')}
          last={!iAmAdmin}
          onPress={open('/mensajes/contacto/[id]')}
        />
        {iAmAdmin ? (
          <>
            <ListItem
              title={admin ? t('messages.removeAdmin') : t('messages.makeAdmin')}
              onPress={() => void setRole(admin ? 'member' : 'admin')}
            />
            <ListItem title={t('messages.removeMember')} last onPress={() => setRemoving(true)} />
          </>
        ) : null}
      </View>
      <StatusText message={update.error ? t('messages.groupFailed') : null} />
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
              trailing={
                isAdmin(group, id) ? (
                  <Badge label={t('messages.admin')} align="center" />
                ) : undefined
              }
              last={i === ids.length - 1 && !canAdd(group, runtime.accountId)}
              onPress={id !== runtime.accountId ? () => setSelected(id) : undefined}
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
      <StatusText message={add.error ? t('messages.groupFailed') : null} />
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
                disabled={!name.trim() || name.trim() === group.name || save.busy}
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
              disabled={label.trim() === (group.labels[runtime.accountId] ?? '') || save.busy}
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
      <StatusText message={save.error ? t('messages.groupFailed') : null} />
    </>
  );
}

function GroupInfo({ runtime, group }: Props) {
  const { t } = useTranslation();
  const readChat = useCallback(
    (r: MessagingRuntime) => r.chat(group.id, group.mode),
    [group.id, group.mode],
  );
  const chat = useMessagingData(readChat);
  // Salir no se deshace: va al final, no fijo al pie, y se confirma.
  const [confirming, setConfirming] = useState<'leave' | 'delete' | null>(null);
  return (
    <Screen header={<ScreenHeader title={t('messages.groupInfo')} leading={<BackButton />} />}>
      <View style={{ alignItems: 'center', gap: space[1] }}>
        <Avatar name={group.name} large />
        <Text variant="titleMd" align="center">
          {group.name}
        </Text>
        <Text tone="inkMuted">{t('messages.membersCount', { count: group.members.length })}</Text>
        {group.left ? <Text tone="inkMuted">{t('messages.youLeft')}</Text> : null}
      </View>
      <Members runtime={runtime} group={group} />
      <ListItem
        title={t('messages.disappearing')}
        trailing={<Text tone="inkMuted">{t(`messages.timers.${chat?.timer ?? 'off'}`)}</Text>}
        chevron
        onPress={() =>
          router.push({
            pathname: '/mensajes/temporales/[id]',
            params: { id: group.id, modo: group.mode },
          })
        }
      />
      {chat ? (
        <HiddenChatSwitch
          runtime={runtime}
          chat={chat}
          mode={group.mode}
          label={t('messages.hideChat')}
          description={t('messages.hideChatSub')}
          last
        />
      ) : null}
      {group.left ? null : <Settings runtime={runtime} group={group} />}
      {/* Del grupo se sale; el chat de uno en el que ya no se está, se elimina de este móvil. */}
      <Button
        label={t(group.left ? 'messages.deleteChat' : 'messages.leaveGroup')}
        variant="secondary"
        block
        onPress={() => setConfirming(group.left ? 'delete' : 'leave')}
      />
      {confirming ? (
        <ConfirmSheet
          danger
          title={t(confirming === 'leave' ? 'messages.leaveGroup' : 'messages.deleteChat')}
          text={t(
            confirming === 'leave' ? 'messages.leaveGroupConfirmText' : 'messages.deleteGroupText',
          )}
          onClose={() => setConfirming(null)}
          onConfirm={async () => {
            if (confirming === 'leave') {
              await runtime.leaveGroup(group.id);
              return router.back();
            }
            await runtime.forget(group.mode, group.id);
            router.dismissTo('/mensajes');
          }}
        />
      ) : null}
    </Screen>
  );
}

/** Info del grupo (m-msg-grupo-info, MSG-02 y MSG-03): miembros, etiquetas, permisos y salir. */
export default function InfoGrupo() {
  const { t } = useTranslation();
  const { peerId } = useChatParams();
  const runtime = useMessaging((s) => s.runtime);
  const read = useCallback(
    async (r: MessagingRuntime) => ({ group: peerId ? await r.group(peerId) : null }),
    [peerId],
  );
  const data = useMessagingData(read);
  if (!runtime || !data) return <MessagingFallback title={t('messages.groupInfo')} />;
  const { group } = data;
  if (!group) return <MissingScreen title={t('messages.groupInfo')} />;
  return (
    <HiddenGate runtime={runtime} peerId={group.id} mode={group.mode}>
      <GroupInfo runtime={runtime} group={group} />
    </HiddenGate>
  );
}
