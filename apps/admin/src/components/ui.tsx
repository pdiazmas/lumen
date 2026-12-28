'use client';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type FormEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { errorMessage } from '@/lib/api';
import type { ActionResult } from '@/lib/useAction';
import type { Resource } from '@/lib/useResource';

type Tone = 'success' | 'warning' | 'danger' | 'info';

export function Badge({ tone, children }: { tone?: Tone; children: ReactNode }) {
  return <span className={tone ? `badge badge--${tone}` : 'badge'}>{children}</span>;
}

type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & {
  variant?: 'solid' | 'secondary' | 'danger';
  small?: boolean;
  onClick: () => unknown;
  ref?: Ref<HTMLButtonElement>;
};

/** Botón que no se puede volver a pulsar hasta que acaba lo que ha empezado. */
export function Button({ variant, small, className, onClick, ...props }: ButtonProps) {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const classes = ['btn', variant && `btn--${variant}`, small && 'btn--sm', className];
  const press = async () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await onClick();
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  // `aria-disabled` y no `disabled`: así el foco se queda en el botón mientras se envía.
  return (
    <button
      type="button"
      className={classes.filter(Boolean).join(' ')}
      aria-disabled={busy || undefined}
      onClick={press}
      {...props}
    />
  );
}

/** Campos con su botón `submit`: Intro lo pulsa, con la misma espera que un clic. */
export function Form({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <form className={className} onSubmit={(event) => event.preventDefault()}>
      {children}
    </form>
  );
}

/** Acción que mueve dinero, cierra algo o no tiene vuelta atrás: se confirma en el mismo sitio. */
export function ConfirmButton({
  label,
  about,
  confirm,
  onConfirm,
  variant = 'danger',
  small,
  disabled,
}: {
  label: string;
  /** Sobre quién o qué, si en la página hay varios botones iguales. */
  about?: string;
  /** Qué va a pasar, con la persona o el importe: «Devolver 30,90 €». */
  confirm: string;
  onConfirm: () => unknown;
  variant?: ButtonProps['variant'];
  small?: boolean;
  disabled?: boolean;
}) {
  const [asking, setAsking] = useState(false);
  const opened = useRef(false);
  const start = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (asking) cancel.current?.focus();
    else if (opened.current) start.current?.focus();
    opened.current = asking;
  }, [asking]);
  if (!asking)
    return (
      <Button
        ref={start}
        variant={variant}
        small={small}
        disabled={disabled}
        aria-label={about && `${label}: ${about}`}
        onClick={() => setAsking(true)}
      >
        {label}
      </Button>
    );
  return (
    <span
      className="row"
      role="group"
      aria-label={confirm}
      onKeyDown={(event) => event.key === 'Escape' && setAsking(false)}
    >
      <Button
        variant={variant}
        small={small}
        onClick={async () => {
          await onConfirm();
          setAsking(false);
        }}
      >
        {confirm}
      </Button>
      <Button ref={cancel} variant="secondary" small={small} onClick={() => setAsking(false)}>
        Cancelar
      </Button>
    </span>
  );
}

export function Chips<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="row" role="group" aria-label={label}>
      {options.map(([key, name]) => (
        <button
          key={key}
          type="button"
          className="chip"
          aria-pressed={key === value}
          onClick={() => onChange(key)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

export function Alert({
  tone,
  title,
  children,
}: {
  tone?: 'info' | 'danger';
  title: string;
  children?: ReactNode;
}) {
  return (
    <div
      className={tone ? `alert alert--${tone}` : 'alert'}
      role={tone === 'danger' ? 'alert' : 'note'}
    >
      <strong>{title}</strong>
      {children ? <span className="mut">{children}</span> : null}
    </div>
  );
}

/**
 * Resultado de una acción: se anuncia y, si el botón que la hizo ya no está, recoge el foco para
 * no volver a empezar desde el menú.
 */
export function Result({ value, children }: { value: ActionResult | null; children?: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (value && document.activeElement === document.body) box.current?.focus();
  });
  if (!value) return null;
  const { tone, text } = value;
  return (
    <div
      ref={box}
      tabIndex={-1}
      className={`alert alert--${tone ?? 'info'}`}
      role={tone === 'danger' ? 'alert' : 'status'}
    >
      <strong>{text}</strong>
      {children}
    </div>
  );
}

/** Campo con su etiqueta, ayuda y error ligados para los lectores de pantalla. */
export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  children: (control: {
    id: string;
    'aria-invalid': boolean | undefined;
    'aria-describedby': string | undefined;
  }) => ReactNode;
}) {
  const id = useId();
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children({
        id,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': described || undefined,
      })}
      {hint ? (
        <span id={`${id}-hint`} className="t-body-sm mut">
          {hint}
        </span>
      ) : null}
      {error ? (
        <span id={`${id}-error`} className="error" role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}

/** Buscador que pregunta al enviar, no en cada tecla: cada búsqueda queda en el registro. */
export function SearchForm({
  label,
  initial = '',
  onSearch,
}: {
  label: string;
  /** Lo que ya se estaba buscando al llegar. */
  initial?: string;
  onSearch: (text: string) => void;
}) {
  const [text, setText] = useState(initial);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSearch(text.trim());
  };
  return (
    <form className="row" role="search" onSubmit={submit}>
      <input
        className="search"
        type="search"
        aria-label={label}
        placeholder={label}
        maxLength={60}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <button type="submit" className="btn btn--secondary btn--sm">
        Buscar
      </button>
    </form>
  );
}

/** Conversación o prueba: el texto de una persona, con quién y cuándo. */
export function Quote({ by, children }: { by?: ReactNode; children: string }) {
  return (
    <div className="quote">
      {by ? <div className="t-caption mut">{by}</div> : null}
      <bdi>{children}</bdi>
    </div>
  );
}

/** Aviso fijo de las pantallas con datos de personas (d-adm-usuario, d-adm-kyc). */
export function TemporaryAccess() {
  return (
    <Alert tone="info" title="Acceso temporal y registrado">
      Ves solo lo necesario para este caso. Cada consulta queda en el registro de accesos.
    </Alert>
  );
}

/** Tabla que se desplaza dentro de su hueco y dice cuándo no hay nada. */
export function Table({
  label,
  head,
  empty = 'No hay nada que mostrar.',
  children,
}: {
  label: string;
  head: string[];
  empty?: string;
  children: ReactNode[];
}) {
  if (children.length === 0) return <p className="mut">{empty}</p>;
  return (
    <div className="scroll" role="group" aria-label={label} tabIndex={0}>
      <table>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

/** Lo que tarda en decirse por qué no llega: despierto, el servidor contesta mucho antes. */
const WAKING_AFTER_MS = 5_000;

function Loading() {
  const [waking, setWaking] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaking(true), WAKING_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  return waking ? 'El servidor está despertando: puede tardar un minuto…' : 'Cargando…';
}

/** Pinta lo cargado; si falla, dice por qué y deja reintentar sin esconder lo que ya había. */
export function Loaded<T>({
  resource: { data, error, reload },
  found,
  children,
}: {
  resource: Resource<T>;
  /** Lo que se anuncia al acabar una búsqueda: «12 cuentas». */
  found?: (data: T) => string;
  children: (data: T) => ReactNode;
}) {
  const loading = data === null && !error;
  return (
    <>
      {error ? (
        <div className="alert alert--danger" role="alert">
          <strong>No se ha podido cargar</strong>
          <span className="mut">{errorMessage(error)}</span>
          <div>
            <Button small variant="secondary" onClick={reload}>
              Reintentar
            </Button>
          </div>
        </div>
      ) : null}
      {/* Siempre el mismo elemento: un lector de pantalla solo anuncia lo que cambia dentro. */}
      {loading || found ? (
        <p className={loading ? 'mut' : 'said'} role="status">
          {loading ? <Loading /> : data !== null && found?.(data)}
        </p>
      ) : null}
      {data === null ? null : children(data)}
    </>
  );
}

export function Page({
  title,
  about,
  action,
  children,
}: {
  title: string;
  /**
   * De qué caso o persona es, cuando ya se sabe: el foco va al título para que quien no ve la
   * pantalla oiga que ha cambiado (LEG-05). Si ya está en otro sitio, no se le quita.
   */
  about?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (about && document.activeElement === document.body) heading.current?.focus();
  }, [about]);
  return (
    <>
      <title>{`${title} · LUMEN`}</title>
      <header className="dhead">
        <h1 ref={heading} tabIndex={-1} className="t-title-lg">
          {title}
        </h1>
        {action}
      </header>
      <div className="dcont">{children}</div>
    </>
  );
}

/** Colas que llegan con su pilar o su tarea: se ven en el menú pero aún no tienen datos. */
export function Unavailable({ title, reason }: { title: string; reason: string }) {
  return (
    <Page title={title}>
      <Alert title="Aún no disponible">{reason}</Alert>
    </Page>
  );
}
