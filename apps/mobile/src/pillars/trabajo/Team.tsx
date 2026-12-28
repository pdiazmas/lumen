import {
  INVITABLE_ROLES,
  UsernameSchema,
  type CompanyMember,
  type CompanyMemberAdd,
} from '@lumen/contracts';
import {
  Avatar,
  Button,
  ListItem,
  SecurityAlert,
  StatusText,
  Text,
  TextField,
  announce,
  space,
} from '@lumen/ui';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/api/client';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useAction } from '@/api/useAction';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection, SectionTitle } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useConfirmedAction } from '@/shell/useConfirmedAction';
import { trabajoApi } from './api';
import { Lacking } from './Lacking';
import { PasskeyNeeded } from './PasskeyNeeded';

type Role = CompanyMemberAdd['role'];
/** Fallos al invitar que se explican con más que una línea. */
const EXPLAINED = ['NOT_FOUND', 'LIMIT_REACHED', 'CONFLICT'];

/**
 * Equipo de una empresa (EMP-01): quién puede actuar por ella y con qué rol. Quien gestiona lo ve;
 * solo el propietario suma o quita gente, por su nombre de usuario de LUMEN.
 */
export default function Team() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, failed, missing, reload } = useFocusedResource(
    useCallback(async () => {
      const [{ members }, { companies }] = await Promise.all([
        trabajoApi.members(id),
        trabajoApi.myCompanies(),
      ]);
      return { members, company: companies.find((company) => company.id === id) };
    }, [id]),
  );
  const [username, setUsername] = useState('');
  const [role, setRole] = useState<Role>('empleado');
  const handle = UsernameSchema.safeParse(username.trim().replace(/^@/, '').toLowerCase());
  const add = useAction(async () => {
    if (!handle.success) return;
    try {
      await trabajoApi.addMember(id, { username: handle.data, role });
    } catch (error) {
      // Puede que ya esté: la lista lo dirá.
      if (error instanceof ApiError && error.code === 'CONFLICT') void reload();
      throw error;
    }
    announce(t('trabajo.said.invited', { name: `@${handle.data}` }));
    setUsername('');
    await reload();
  });
  const [leaving, setLeaving] = useState<CompanyMember | null>(null);
  const remove = async (member: CompanyMember) => {
    await trabajoApi.removeMember(id, member.accountId);
    announce(
      t(member.pending ? 'trabajo.said.inviteCancelled' : 'trabajo.said.removed', {
        name: member.name,
      }),
    );
    setLeaving(null);
    await reload();
  };
  const [changing, setChanging] = useState<CompanyMember | null>(null);
  const newRole = (member: CompanyMember) => (member.role === 'gestor' ? 'empleado' : 'gestor');
  const changeRole = async (member: CompanyMember) => {
    await trabajoApi.setRole(id, member.accountId, { role: newRole(member) });
    announce(t(`trabajo.said.role.${newRole(member)}`, { name: member.name }));
    setChanging(null);
    await reload();
  };
  const [heir, setHeir] = useState<CompanyMember | null>(null);
  const transfer = useConfirmedAction(
    async (member: CompanyMember) => {
      // Si se perdió la respuesta, la lista ya enseña a quién se ofrece.
      await trabajoApi.offerCompany(id, member.accountId).finally(() => void reload());
      setHeir(null);
      announce(t('trabajo.said.offered', { name: member.name }));
    },
    {
      LIMIT_REACHED: 'trabajo.team.transferLimit',
      SHIFTS_UNPAID: 'trabajo.errors.owedShifts',
    },
    { reason: 'trabajo.team.confirmForTransfer' },
  );
  const withdraw = useAction(async () => {
    await trabajoApi.answerOffer(id, false).finally(() => void reload());
    announce(t('trabajo.said.offerDropped'));
  });
  const members = data?.members ?? [];
  const owner = data?.company?.role === 'propietario';
  const managers = members.filter((member) => member.role === 'gestor' && !member.pending);
  const chosen = managers.find((member) => member.offered);
  const leaveTitle = ({ pending, name }: CompanyMember) =>
    t(pending ? 'trabajo.team.cancelInviteName' : 'trabajo.team.removeName', { name });
  const leaveText = ({ pending, role: current }: CompanyMember) => {
    if (pending) return t('trabajo.team.cancelInviteText');
    return t(
      current === 'empleado' ? 'trabajo.team.removeEmployeeText' : 'trabajo.team.removeText',
    );
  };
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      stale={failed && Boolean(data)}
      loading={!data && !failed}
      missing={missing}
      header={<ScreenHeader title={t('trabajo.team.title')} leading={<BackButton />} />}
    >
      {data?.company ? <Text tone="inkMuted">{data.company.name}</Text> : null}
      <ListSection title={t('trabajo.team.members')}>
        <View>
          {members.map((member, i) => (
            <ListItem
              key={member.accountId}
              leading={<Avatar name={member.name} />}
              title={member.name}
              subtitle={
                member.pending
                  ? `${t('trabajo.team.pending')} · ${t(`trabajo.team.role.${member.role}`)}`
                  : t(`trabajo.team.role.${member.role}`)
              }
              trailing={
                owner && member.role !== 'propietario' ? (
                  <View style={{ alignItems: 'flex-end' }}>
                    <Button
                      label={t(`trabajo.team.make.${newRole(member)}`)}
                      accessibilityLabel={t(`trabajo.team.makeName.${newRole(member)}`, {
                        name: member.name,
                      })}
                      variant="ghost"
                      small
                      onPress={() => setChanging(member)}
                    />
                    <Button
                      label={t(
                        member.pending ? 'trabajo.team.cancelInvite' : 'trabajo.team.remove',
                      )}
                      accessibilityLabel={leaveTitle(member)}
                      variant="ghost"
                      small
                      onPress={() => setLeaving(member)}
                    />
                  </View>
                ) : undefined
              }
              last={i === members.length - 1}
            />
          ))}
        </View>
      </ListSection>
      <StatusText message={transfer.error} />
      {owner && !managers.length && members.some((member) => member.role === 'empleado') ? (
        <Text variant="bodySm" tone="inkMuted">
          {t('trabajo.team.transferNeedsManager')}
        </Text>
      ) : null}
      {owner && managers.length ? (
        // La empresa es de alguien: quien la deja elige antes quién responde de ella.
        <ListSection title={t('trabajo.team.transferTitle')}>
          <Text tone="inkMuted">
            {chosen
              ? t('trabajo.team.offerWaiting', { name: chosen.name })
              : t('trabajo.team.transferHelp')}
          </Text>
          <StatusText message={withdraw.error} />
          {chosen ? (
            <Button
              label={t('trabajo.team.withdrawOffer')}
              variant="secondary"
              loading={withdraw.busy}
              onPress={() => void withdraw.run()}
            />
          ) : null}
          {(chosen ? [] : managers).map((member, i) => (
            <ListItem
              key={member.accountId}
              leading={<Avatar name={member.name} />}
              title={t('trabajo.team.transferTo', { name: member.name })}
              fullText
              chevron
              last={i === managers.length - 1}
              onPress={() => setHeir(member)}
            />
          ))}
        </ListSection>
      ) : null}
      {owner ? (
        <View style={{ gap: space[4] }}>
          {add.errorCode === 'NOT_FOUND' ? (
            <SecurityAlert
              tone="info"
              title={t('trabajo.team.notFound')}
              text={t('trabajo.team.notFoundText')}
            />
          ) : null}
          {add.errorCode === 'LIMIT_REACHED' ? (
            <SecurityAlert
              tone="info"
              title={t('trabajo.team.full')}
              text={t('trabajo.team.fullText')}
            />
          ) : null}
          {add.errorCode === 'CONFLICT' ? (
            <SecurityAlert
              tone="info"
              title={t('trabajo.team.already')}
              text={t('trabajo.team.alreadyText')}
            />
          ) : null}
          {add.errorCode === 'PASSKEY_REQUIRED' ? (
            <PasskeyNeeded />
          ) : add.errorCode && EXPLAINED.includes(add.errorCode) ? null : (
            <StatusText message={add.error} />
          )}
          <TextField
            label={t('trabajo.team.username')}
            help={t('trabajo.team.usernameHelp')}
            value={username}
            onChangeText={setUsername}
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={31}
          />
          {/* En lista y no en pastillas: cada rol explica lo que permite y no cabe en una fila. */}
          <View accessibilityRole="radiogroup" accessibilityLabel={t('trabajo.team.roleLabel')}>
            <SectionTitle>{t('trabajo.team.roleLabel')}</SectionTitle>
            {INVITABLE_ROLES.map((item, i) => (
              <ListItem
                key={item}
                title={t(`trabajo.team.role.${item}`)}
                selected={role === item}
                last={i === INVITABLE_ROLES.length - 1}
                onPress={() => setRole(item)}
              />
            ))}
          </View>
          <Lacking fields={handle.success ? [] : [t('trabajo.team.username')]} />
          <Button
            label={t('trabajo.team.add')}
            variant="primary"
            block
            disabled={!handle.success}
            loading={add.busy}
            onPress={() => void add.run()}
          />
        </View>
      ) : null}
      {transfer.sheet}
      {heir ? (
        <ConfirmSheet
          title={t('trabajo.team.transferTo', { name: heir.name })}
          confirmLabel={t('trabajo.team.transfer')}
          text={t('trabajo.team.transferText', { name: heir.name })}
          onConfirm={async () => {
            setHeir(null);
            void transfer.run(heir);
          }}
          onClose={() => setHeir(null)}
        />
      ) : null}
      {changing ? (
        <ConfirmSheet
          title={t(`trabajo.team.makeName.${newRole(changing)}`, { name: changing.name })}
          confirmLabel={t(`trabajo.team.make.${newRole(changing)}`)}
          text={t(`trabajo.team.makeText.${newRole(changing)}`)}
          onConfirm={() => changeRole(changing)}
          onClose={() => setChanging(null)}
        />
      ) : null}
      {leaving ? (
        <ConfirmSheet
          title={leaveTitle(leaving)}
          confirmLabel={t(leaving.pending ? 'trabajo.team.cancelInvite' : 'trabajo.team.remove')}
          cancelLabel={leaving.pending ? t('trabajo.team.keepInvite') : undefined}
          text={leaveText(leaving)}
          onConfirm={() => remove(leaving)}
          onClose={() => setLeaving(null)}
        />
      ) : null}
    </Screen>
  );
}
