'use client';
import { CLAIM_ANSWER_MAX, StaffShopAnswerSchema } from '@lumen/contracts';
import { useState } from 'react';
import { Button, Field } from '@/components/ui';
import { isValid } from '@/lib/api';
import { useDraft } from '@/lib/useDraft';

/** El formulario se abre debajo de la tabla: se lleva allí a quien lo ha pedido (R7A-09). */
const focusOnce = (field: HTMLTextAreaElement | null) => field?.focus();

/** Una decisión se explica: la lee a quien le afecta (JOR-04). */
export function Explain({
  title,
  about,
  label,
  hint,
  draft,
  onSend,
  onCancel,
}: {
  title: string;
  /** De qué es, con su importe. */
  about: string;
  label: string;
  /** Quién lo va a leer. */
  hint: string;
  /** Con qué nombre se guarda lo escrito a medias. */
  draft: string;
  onSend: (answer: string) => Promise<boolean>;
  onCancel: () => void;
}) {
  const { text, write, sent } = useDraft(draft);
  const [issue, setIssue] = useState<string | null>(null);
  const send = async () => {
    const answer = text.trim();
    if (!isValid(StaffShopAnswerSchema.shape.answer, answer))
      return setIssue(`${label}: explícalo (10 caracteres o más).`);
    setIssue(null);
    if (await onSend(answer)) sent(text);
  };
  return (
    <section className="card" aria-label={title}>
      <h2>
        {title}: {about}
      </h2>
      <Field label={label} hint={hint} error={issue}>
        {(control) => (
          <textarea
            {...control}
            ref={focusOnce}
            maxLength={CLAIM_ANSWER_MAX}
            value={text}
            onChange={(e) => write(e.target.value)}
          />
        )}
      </Field>
      <div className="row">
        <Button small variant="solid" onClick={send}>
          {title}
        </Button>
        <Button small variant="secondary" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </section>
  );
}
