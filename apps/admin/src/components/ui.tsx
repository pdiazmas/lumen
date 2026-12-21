import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Tone = 'success' | 'warning' | 'danger' | 'info';

export function Badge({ tone, children }: { tone?: Tone; children: ReactNode }) {
  return <span className={tone ? `badge badge--${tone}` : 'badge'}>{children}</span>;
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'solid' | 'secondary' | 'danger';
  small?: boolean;
};

export function Button({ variant, small, className, ...props }: ButtonProps) {
  const classes = ['btn', variant && `btn--${variant}`, small && 'btn--sm', className];
  return <button type="button" className={classes.filter(Boolean).join(' ')} {...props} />;
}

export function Chips<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="row" role="group">
      {options.map(([key, label]) => (
        <button
          key={key}
          type="button"
          className="chip"
          aria-pressed={key === value}
          onClick={() => onChange(key)}
        >
          {label}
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

/** Aviso fijo de las pantallas con datos de personas (d-adm-usuario, d-adm-kyc). */
export function TemporaryAccess() {
  return (
    <Alert tone="info" title="Acceso temporal y registrado">
      Ves solo lo necesario para este caso. Cada consulta queda en el registro de accesos.
    </Alert>
  );
}

export function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <table>
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

export function Loading({ error }: { error: string | null }) {
  return error ? (
    <Alert tone="danger" title="No se ha podido cargar">
      {error}
    </Alert>
  ) : (
    <p className="mut">Cargando…</p>
  );
}

export function Page({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <header className="dhead">
        <h1 className="t-title-lg">{title}</h1>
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
