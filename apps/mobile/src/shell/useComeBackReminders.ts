import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState } from 'react-native';
import { VERIFIED_PILLARS } from '@/pillars/names';
import { compiledPillars } from '@/pillars/registry';
import { useNotificationPrefs } from '@/state/notificationPrefs';
import { usePreferences } from '@/state/preferences';
import { useSession } from '@/state/session';
import { scheduleComeBack } from './comeBack';

/**
 * Los apartados con recordatorio propio, en el orden en que se recuerdan. Citas no lo tiene: con el
 * móvil bloqueado contaría a cualquiera que la persona está en Citas (SEC-05).
 */
const TOPICS = ['banco', 'trabajo', 'social'] as const;

/**
 * Mantiene programados los recordatorios para volver: al abrir la app, al volver a ella y al salir
 * se empujan a un día después, y al apagar el ajuste se cancelan. De un pilar con los avisos
 * apagados, o que pide una verificación que falta, no se recuerda nada.
 */
export function useComeBackReminders() {
  const { t } = useTranslation();
  const enabled = usePreferences((s) => s.comeBack);
  const topics = useNotificationPrefs((s) => s.prefs?.topics);
  const verified = useSession((s) => s.account?.verified !== false);
  useEffect(() => {
    const pillars: readonly string[] = compiledPillars();
    const texts = TOPICS.filter(
      (topic) =>
        pillars.includes(topic) &&
        topics?.[topic] !== false &&
        (verified || !VERIFIED_PILLARS.includes(topic)),
    ).map((topic) => t(`center.comeBack.${topic}`));
    const plan = () => void scheduleComeBack(texts, enabled).catch(() => undefined);
    plan();
    const sub = AppState.addEventListener('change', (state) => state !== 'inactive' && plan());
    return () => sub.remove();
  }, [enabled, topics, verified, t]);
}
