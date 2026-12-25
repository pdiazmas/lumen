'use client';
import { ROLE_PERMISSIONS, type StaffPermission, type StaffSession } from '@lumen/contracts';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Loaded, Page } from '@/components/ui';
import { api } from '@/lib/api';
import { signInPath, staffToken } from '@/lib/session';
import { ROLE } from '@/lib/text';
import { useResource } from '@/lib/useResource';

export const StaffSessionContext = createContext<StaffSession | null>(null);

/** Sesión del personal: solo existe dentro del panel, tras entrar con la llave. */
export const useStaffSession = () => {
  const session = useContext(StaffSessionContext);
  if (!session) throw new Error('useStaffSession fuera del panel');
  return session;
};

export const can = (session: StaffSession, permission: StaffPermission) =>
  ROLE_PERMISSIONS[session.member.role].includes(permission);

interface NavItem {
  href: string;
  label: string;
  permission?: StaffPermission;
}

const NAV: NavItem[] = [
  { href: '/', label: 'Resumen' },
  { href: '/usuarios', label: 'Usuarios', permission: 'users' },
  { href: '/empresas', label: 'Empresas', permission: 'users' },
  { href: '/verificacion', label: 'Verificación', permission: 'kyc' },
  { href: '/moderacion', label: 'Moderación', permission: 'moderation' },
  { href: '/fraude', label: 'Fraude', permission: 'fraud' },
  { href: '/soporte', label: 'Soporte', permission: 'support' },
];

const PLATFORM: NavItem[] = [
  { href: '/fases', label: 'Activación por fases' },
  { href: '/estado', label: 'Estado del servicio' },
  { href: '/accesos', label: 'Registro de accesos', permission: 'audit' },
  { href: '/personal', label: 'Personal', permission: 'staff' },
  { href: '/llaves', label: 'Mis llaves' },
];

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

/** Cada cuánto se avisa al servidor de que se sigue trabajando, aunque solo se esté escribiendo. */
const KEEP_ALIVE_MS = 5 * 60_000;

/** Mantiene viva la sesión mientras se usa el teclado o el ratón, para no perder lo escrito. */
function useKeepAlive(session: StaffSession | null) {
  useEffect(() => {
    if (!session) return;
    let last = Date.now();
    const touch = () => {
      if (Date.now() - last < KEEP_ALIVE_MS) return;
      last = Date.now();
      void api('GET', 'session').catch(() => undefined);
    };
    const events = ['keydown', 'pointerdown'] as const;
    events.forEach((name) => window.addEventListener(name, touch));
    return () => events.forEach((name) => window.removeEventListener(name, touch));
  }, [session]);
}

/** Minutos que quedan de sesión, al día mientras se mira. */
function SessionLeft({ expiresAt }: { expiresAt: string }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return `Sesión · ${Math.max(0, Math.floor((new Date(expiresAt).getTime() - now) / 60_000))} min`;
}

export function Shell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const signedIn = useResource(async () => {
    if (staffToken.get()) return api<StaffSession>('GET', 'session');
    router.replace(signInPath());
    return null;
  }, []);
  const session = signedIn.data;
  useKeepAlive(session);

  if (!session)
    return (
      <main>
        <Page title="Administración interna">
          <Loaded resource={signedIn}>{() => null}</Loaded>
        </Page>
      </main>
    );

  const link = (item: NavItem) => {
    const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
    return item.permission && !can(session, item.permission) ? null : (
      <Link
        key={item.href}
        href={item.href}
        className="nav"
        aria-current={active ? 'page' : undefined}
      >
        {item.label}
      </Link>
    );
  };

  const signOut = async () => {
    await api('DELETE', 'session').catch(() => undefined);
    staffToken.close();
    router.replace('/entrar');
  };

  return (
    <StaffSessionContext.Provider value={session}>
      <a className="skip" href="#contenido">
        Saltar al contenido
      </a>
      <div className="desk">
        <nav className="side" aria-label="Administración interna">
          <Link href="/" className="logo">
            lumen<span>.</span>
          </Link>
          <div className="navt">Administración interna</div>
          {NAV.map(link)}
          <div className="navt">Plataforma</div>
          {PLATFORM.map(link)}
          <div className="me">
            <div className="avatar" aria-hidden>
              {initials(session.member.name)}
            </div>
            <div className="sp">
              <div className="t-label">{session.member.name}</div>
              <div className="t-body-sm mut">
                {ROLE[session.member.role]} · <SessionLeft expiresAt={session.expiresAt} />
              </div>
            </div>
          </div>
          <button type="button" className="nav" onClick={signOut}>
            Salir
          </button>
        </nav>
        <main className="main" id="contenido" tabIndex={-1}>
          {children}
        </main>
      </div>
    </StaffSessionContext.Provider>
  );
}
