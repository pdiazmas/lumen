import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState } from 'react-native';
import { compiledPillars } from '@/pillars/registry';
import { useNotificationPrefs } from '@/state/notificationPrefs';
import { usePreferences } from '@/state/preferences';
import { scheduleComeBack } from './comeBack';

/**
 * Los apartados con recordatorio propio, en el orden en que se recuerdan. Citas no lo tiene: con el
 * móvil bloqueado contaría a cualquiera que la persona está en Citas (SEC-05).
 */
const TOPICS = ['banco', 'trabajo', 'social'] as const;

/**
 * Mantiene programados los recordatorios para volver: al abrir la app y cada vez que vuelve a
 * primer plano se empujan un día más, y al apagar el ajuste se cancelan. De un pilar con los avisos
 * apagados no se recuerda nada.
 */
export function useComeBackReminders() {
  const { t } = useTranslation();
  const enabled = usePreferences((s) => s.comeBack);
  const topics = useNotificationPrefs((s) => s.prefs?.topics);
  useEffect(() => {
    const pillars: readonly string[] = compiledPillars();
    const texts = TOPICS.filter(
      (topic) => pillars.includes(topic) && topics?.[topic] !== false,
    ).map((topic) => t(`center.comeBack.${topic}`));
    const plan = () => void scheduleComeBack(texts, enabled).catch(() => undefined);
    plan();
    const sub = AppState.addEventListener('change', (state) => state === 'active' && plan());
    return () => sub.remove();
  }, [enabled, topics, t]);
}
