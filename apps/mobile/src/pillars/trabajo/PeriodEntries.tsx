import { Button, IconButton, ListItem, Sheet, TextField, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { ListSection } from '@/shell/ListSection';
import { useToday } from '@/shell/useToday';

/** Una etapa con años: sirve igual para experiencia (puesto, empresa) y formación (título, centro). */
export interface PeriodEntry {
  what: string;
  where: string;
  fromYear: number;
  toYear: number | null;
}

interface PeriodLabels {
  what: string;
  where: string;
  /** Un centro de estudios admite un nombre más largo que una empresa. */
  whereMax: number;
}

const YEAR = /^(19[5-9]\d|20\d\d)$/;

function EntrySheet({
  title,
  labels,
  onAdd,
  onClose,
}: {
  title: string;
  labels: PeriodLabels;
  onAdd: (entry: PeriodEntry) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [what, setWhat] = useState('');
  const [where, setWhere] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const thisYear = useToday().getFullYear();
  const ordered = !to || Number(to) >= Number(from);
  const future = (year: string) =>
    Number(year) > thisYear ? t('trabajo.yearFuture', { year: thisYear }) : undefined;
  const ready =
    what.trim() &&
    where.trim() &&
    YEAR.test(from) &&
    (!to || YEAR.test(to)) &&
    ordered &&
    !future(from) &&
    !future(to);
  return (
    <Sheet visible title={title} onClose={onClose}>
      <TextField label={labels.what} value={what} onChangeText={setWhat} maxLength={80} />
      <TextField
        label={labels.where}
        value={where}
        onChangeText={setWhere}
        maxLength={labels.whereMax}
      />
      <View style={{ flexDirection: 'row', gap: space[3] }}>
        <View style={{ flex: 1 }}>
          <TextField
            label={t('trabajo.fromYear')}
            value={from}
            onChangeText={setFrom}
            keyboardType="number-pad"
            maxLength={4}
            error={future(from)}
          />
        </View>
        <View style={{ flex: 1 }}>
          <TextField
            label={t('trabajo.toYear')}
            help={t('trabajo.toYearHelp')}
            value={to}
            onChangeText={setTo}
            keyboardType="number-pad"
            maxLength={4}
            error={ordered ? future(to) : t('trabajo.yearsOrder')}
          />
        </View>
      </View>
      <Button
        label={t('common.add')}
        block
        onPress={
          ready
            ? () =>
                onAdd({
                  what: what.trim(),
                  where: where.trim(),
                  fromYear: Number(from),
                  toYear: to ? Number(to) : null,
                })
            : undefined
        }
      />
    </Sheet>
  );
}

/** Lista editable de etapas, con su hoja para añadir (TRA-01). */
export function PeriodEntries({
  title,
  addLabel,
  labels,
  entries,
  max,
  onChange,
}: {
  title: string;
  addLabel: string;
  labels: PeriodLabels;
  entries: PeriodEntry[];
  max: number;
  onChange: (entries: PeriodEntry[]) => void;
}) {
  const { t } = useTranslation();
  const [adding, setAdding] = useState(false);
  return (
    <ListSection title={title}>
      {entries.map((entry, index) => (
        <ListItem
          // Dos etapas pueden coincidir en todo; el índice las distingue.
          key={`${index}:${entry.what}`}
          title={entry.what}
          subtitle={`${entry.where} · ${entry.fromYear} – ${entry.toYear ?? t('trabajo.present')}`}
          last={index === entries.length - 1}
          trailing={
            <IconButton
              icon="papelera"
              label={t('trabajo.removeEntry', { name: entry.what })}
              onPress={() => onChange(entries.filter((_, i) => i !== index))}
            />
          }
        />
      ))}
      <View style={{ marginTop: space[2] }}>
        <Button
          label={addLabel}
          variant="secondary"
          icon="anadir"
          small
          onPress={entries.length < max ? () => setAdding(true) : undefined}
        />
      </View>
      {adding ? (
        <EntrySheet
          title={addLabel}
          labels={labels}
          onClose={() => setAdding(false)}
          onAdd={(entry) => {
            onChange([...entries, entry]);
            setAdding(false);
          }}
        />
      ) : null}
    </ListSection>
  );
}
