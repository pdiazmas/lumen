import { COVER_LETTER_MAX, COVER_LETTER_TITLE_MAX } from '@lumen/contracts';
import { Button, Sheet, StatusText, TextField, announce } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { trabajoApi } from './api';

/** Hoja para escribir una carta nueva y ponerle un nombre que solo ve su dueña. */
export function NewLetter({
  visible,
  text: written = '',
  onSaved,
  onClose,
}: {
  /** Cerrada, conserva lo escrito. */
  visible: boolean;
  /** Lo que ya estaba escrito en otra parte. */
  text?: string;
  onSaved: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [title, setTitle] = useState('');
  const [text, setText] = useState(written);
  const save = useAction(async () => {
    await trabajoApi.addLetter({ title, text });
    announce(t('trabajo.said.letterSaved'));
    onSaved();
  });
  return (
    <Sheet visible={visible} title={t('trabajo.letters.new')} onClose={onClose} busy={save.busy}>
      <TextField
        label={t('trabajo.letters.name')}
        help={t('trabajo.letters.nameHelp')}
        value={title}
        onChangeText={setTitle}
        maxLength={COVER_LETTER_TITLE_MAX}
      />
      <TextField
        label={t('trabajo.letters.text')}
        value={text}
        onChangeText={setText}
        maxLength={COVER_LETTER_MAX}
        multiline
      />
      <StatusText message={save.error} />
      <Button
        label={t('trabajo.letters.save')}
        variant="primary"
        block
        loading={save.busy}
        onPress={title.trim() && text.trim() ? () => void save.run() : undefined}
      />
    </Sheet>
  );
}
