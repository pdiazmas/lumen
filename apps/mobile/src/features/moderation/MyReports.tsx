import {
  AppealRequestSchema,
  STATEMENT_MAX,
  type AppealRequest,
  type MyDecision,
  type MyReport,
} from '@lumen/contracts';
import {
  Badge,
  Button,
  EmptyState,
  ListItem,
  Sheet,
  StatusText,
  Text,
  TextField,
  type BadgeTone,
  space,
} from '@lumen/ui';
import type { TFunction } from 'i18next';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { useSendOnce } from '@/api/useSendOnce';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useCheckedForm } from '@/shell/useCheckedForm';
import { useFormatDate } from '@/shell/useFormatDate';
import { moderationApi } from './api';

/** Una denuncia propia o una decisión sobre algo tuyo: las dos se pueden reclamar. */
type Entry = (MyReport & { mine: true }) | (MyDecision & { mine: false; reportedAt?: undefined });

const itemTitle = (e: Entry, t: TFunction) =>
  t('moderation.item', {
    target: t(`moderation.target.${e.target}`),
    origin: t(`moderation.origin.${e.origin}`),
  });

function status(e: Entry): { key: 'review' | 'resolved' | 'appealed'; tone: BadgeTone } {
  if (e.appeal === 'abierta') return { key: 'appealed', tone: 'warning' };
  return e.decision || (e.mine && e.closed)
    ? { key: 'resolved', tone: 'success' }
    : { key: 'review', tone: 'neutral' };
}

const appealable = (e: Entry, now: number) =>
  !!e.decision && e.appeal === null && new Date(e.decision.appealUntil).getTime() > now;

/** Lo que contestó el equipo a una reclamación propia. */
function AppealAnswer({ text }: { text: string | null }) {
  const { t } = useTranslation();
  if (!text) return null;
  return (
    <>
      <Text variant="label">{t('moderation.appealAnswer')}</Text>
      <Text tone="inkMuted">{text}</Text>
    </>
  );
}

/** Lo que leemos de una decisión: a quien denunció, el resultado; a la persona afectada, la medida, los motivos y en qué se basa. */
function Outcome({ entry }: { entry: Entry }) {
  const { t } = useTranslation();
  const { decision } = entry;
  // Una reclamación aceptada vuelve a abrir el caso: queda la respuesta, sin decisión todavía.
  if (!decision) {
    return (
      <>
        {entry.mine && entry.closed ? (
          <Text tone="inkMuted">{t('moderation.accountGone')}</Text>
        ) : null}
        <AppealAnswer text={entry.appealResolution} />
      </>
    );
  }
  return (
    <View style={{ gap: space[2] }} accessibilityRole="summary">
      <Text variant="titleSm">
        {entry.mine
          ? t('moderation.whatWeDid', { item: itemTitle(entry, t) })
          : t('moderation.onYouTitle', {
              target: t(`moderation.target.${entry.target}`),
            })}
      </Text>
      {entry.mine ? (
        <Text tone="inkMuted">
          {`${t(`moderation.outcome.${decision.action}`)} ${t('moderation.thanks')}`}
        </Text>
      ) : (
        <>
          <Text>{t(`moderation.measure.${decision.action}`)}</Text>
          <Text tone="inkMuted">{decision.statement}</Text>
          {decision.action === 'sin-infraccion' ? null : (
            <Text variant="bodySm" tone="inkMuted">
              {t(`moderation.ground.${decision.ground}`)}
            </Text>
          )}
        </>
      )}
      {!entry.mine && decision.automatedDetection ? (
        <Text variant="bodySm" tone="inkMuted">
          {t('moderation.automated')}
        </Text>
      ) : null}
      <AppealAnswer text={entry.appealResolution} />
    </View>
  );
}

function AppealSheet({ entry, onClose }: { entry: Entry; onClose: () => void }) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  const { errorOf, refOf, submit } = useCheckedForm(AppealRequestSchema, { text: text.trim() });
  const { caseId, decision } = entry;
  const sendOnce = useSendOnce(
    useCallback((appeal: AppealRequest) => moderationApi.appeal(caseId, appeal), [caseId]),
  );
  const send = useAction(async (appeal: AppealRequest) => {
    // Con la decisión que se ha leído: si el equipo ya ha tomado otra, no se reclama a ciegas.
    await sendOnce({ ...appeal, decidedAt: decision?.decidedAt });
    setSent(true);
  });
  return (
    <Sheet visible title={t('moderation.appeal')} onClose={onClose}>
      {sent ? (
        <>
          <Text accessibilityLiveRegion="polite">{t('moderation.appealSent')}</Text>
          <Button label={t('moderation.done')} variant="secondary" block onPress={onClose} />
        </>
      ) : (
        <>
          <Text variant="label">{itemTitle(entry, t)}</Text>
          <TextField
            ref={refOf('text')}
            label={t('moderation.appealLabel')}
            value={text}
            onChangeText={setText}
            error={errorOf('text', t('moderation.appealShort'))}
            maxLength={STATEMENT_MAX}
            multiline
          />
          <StatusText
            message={send.errorCode === 'CONFLICT' ? t('moderation.appealChanged') : send.error}
          />
          <Button
            label={t('moderation.appealSend')}
            block
            loading={send.busy}
            onPress={submit((appeal) => void send.run(appeal))}
          />
        </>
      )}
    </Sheet>
  );
}

/** Tus denuncias y las decisiones sobre tu cuenta, con su reclamación (m-trv-mis-denuncias). */
export default function MyReports() {
  const { t } = useTranslation();
  const { data, failed, reload } = useResource(moderationApi.mine);
  const date = useFormatDate({ day: 'numeric', month: 'short' });
  const [selected, setSelected] = useState<string | null>(null);
  const [appealing, setAppealing] = useState(false);
  const now = Date.now();
  const entries: Entry[] = [
    ...(data?.decisions ?? []).map((d) => ({ ...d, mine: false as const })),
    ...(data?.reports ?? []).map((r) => ({ ...r, mine: true as const })),
  ];
  const current = entries.find((e) => e.caseId === selected) ?? entries.find((e) => e.decision);

  const row = (e: Entry, i: number, all: Entry[]) => {
    const { key, tone } = status(e);
    const when = e.reportedAt ?? e.decision?.decidedAt;
    return (
      <ListItem
        key={`${e.mine}-${e.caseId}`}
        icon={e.mine ? 'escudo-alerta' : 'candado'}
        title={itemTitle(e, t)}
        subtitle={t('moderation.sub', {
          reason: t(`moderation.reason.${e.reason}`),
          date: when ? date(when) : '',
        })}
        trailing={<Badge label={t(`moderation.status.${key}`)} tone={tone} />}
        selected={current === e}
        last={i === all.length - 1}
        onPress={() => setSelected(e.caseId)}
      />
    );
  };
  const decisions = entries.filter((e) => !e.mine);
  const reports = entries.filter((e) => e.mine);

  return (
    <Screen
      failed={failed && !data}
      loading={!data && !failed}
      onRefresh={reload}
      header={<ScreenHeader title={t('moderation.mine')} leading={<BackButton />} />}
      footer={
        current && appealable(current, now) ? (
          <Button
            label={t('moderation.appeal')}
            variant="secondary"
            block
            onPress={() => setAppealing(true)}
          />
        ) : undefined
      }
    >
      {data && entries.length === 0 ? (
        <EmptyState
          icon="escudo-alerta"
          title={t('moderation.empty')}
          text={t('moderation.emptyText')}
        />
      ) : null}
      {decisions.length > 0 ? (
        <ListSection title={t('moderation.onYou')}>{decisions.map(row)}</ListSection>
      ) : null}
      {reports.length > 0 ? (
        <ListSection title={t('moderation.sentByYou')}>{reports.map(row)}</ListSection>
      ) : null}
      {current ? <Outcome entry={current} /> : null}
      {entries.length > 0 ? (
        <Text variant="bodySm" tone="inkMuted">
          {t('moderation.appealHint')}
        </Text>
      ) : null}
      {appealing && current ? (
        <AppealSheet
          entry={current}
          onClose={() => {
            setAppealing(false);
            void reload();
          }}
        />
      ) : null}
    </Screen>
  );
}
