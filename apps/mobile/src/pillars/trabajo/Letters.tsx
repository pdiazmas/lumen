import { COVER_LETTERS_MAX, type CoverLetter } from '@lumen/contracts';
import { Button, EmptyState, Text } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useNeedsVerification } from '@/shell/VerifyFirst';
import { trabajoApi } from './api';
import { LetterRows } from './LetterRows';
import { NewLetter } from './NewLetter';
import { VerifyWork } from './VerifyWork';

/**
 * Cartas de presentación guardadas (TRA-02): unas pocas, con nombre, para elegir una al inscribirse.
 * La empresa solo ve la que se envía con cada candidatura.
 */
export default function Letters() {
  const { t } = useTranslation();
  const { data, failed, missing, reload } = useFocusedResource(trabajoApi.letters);
  const unverified = useNeedsVerification(missing);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<CoverLetter | null>(null);
  const letters = data?.letters ?? [];
  const full = letters.length >= COVER_LETTERS_MAX;
  const remove = async (letter: CoverLetter) => {
    await trabajoApi.deleteLetter(letter.id);
    setRemoving(null);
    await reload();
  };
  if (unverified) {
    return <VerifyWork title={t('trabajo.letters.title')} back="/trabajo/cartas" />;
  }
  const add = (
    <Button
      label={t('trabajo.letters.new')}
      icon="anadir"
      onPress={full ? undefined : () => setAdding(true)}
    />
  );
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      stale={failed && Boolean(data)}
      loading={!data && !failed}
      header={<ScreenHeader title={t('trabajo.letters.title')} leading={<BackButton />} />}
    >
      {data && !letters.length ? (
        <EmptyState
          icon="documento"
          title={t('trabajo.letters.empty')}
          text={t('trabajo.letters.emptyText')}
          action={add}
        />
      ) : null}
      <LetterRows letters={letters} onRemove={setRemoving} />
      {letters.length ? (
        <>
          {add}
          {full ? (
            <Text tone="inkMuted">{t('trabajo.letters.full', { count: COVER_LETTERS_MAX })}</Text>
          ) : null}
        </>
      ) : null}
      {data ? (
        <NewLetter
          // Al guardar una, la siguiente empieza en blanco.
          key={letters.length}
          visible={adding}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            void reload();
          }}
        />
      ) : null}
      {removing ? (
        <ConfirmSheet
          title={t('trabajo.letters.delete', { name: removing.title })}
          confirmLabel={t('trabajo.deleteAction')}
          text={t('trabajo.letters.deleteText')}
          danger
          onConfirm={() => remove(removing)}
          onClose={() => setRemoving(null)}
        />
      ) : null}
    </Screen>
  );
}
