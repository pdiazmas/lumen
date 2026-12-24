'use client';
import { ROLE_PERMISSIONS, type StaffPermission, type StaffSession } from '@lumen/contracts';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { staffToken } from '@/lib/session';
import { ROLE } from '@/lib/text';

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
];

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

export function Shell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [session, setSession] = useState<StaffSession | null>(null);

  useEffect(() => {
    if (!staffToken.get()) return router.replace('/entrar');
    api<StaffSession>('GET', 'session').then(setSession, () => router.replace('/entrar'));
  }, [router]);

  if (!session) return null;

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
  const left = Math.max(
    0,
    Math.floor((new Date(session.expiresAt).getTime() - Date.now()) / 60_000),
  );

  const signOut = async () => {
    await api('DELETE', 'session').catch(() => undefined);
    staffToken.clear();
    router.replace('/entrar');
  };

  return (
    <StaffSessionContext.Provider value={session}>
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
                {ROLE[session.member.role]} · Sesión · {left} min
              </div>
            </div>
          </div>
          <button type="button" className="nav" onClick={signOut}>
            Salir
          </button>
        </nav>
        <main className="main">{children}</main>
      </div>
    </StaffSessionContext.Provider>
  );
}
