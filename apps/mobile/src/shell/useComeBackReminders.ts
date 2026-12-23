import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState } from 'react-native';
import { compiledPillars } from '@/pillars/registry';
import { usePreferences } from '@/state/preferences';
import { scheduleComeBack } from './comeBack';

/** Los apartados con recordatorio propio, en el orden en que se recuerdan. */
const TOPICS = ['banco', 'trabajo', 'citas', 'social'] as const;

/**
 * Mantiene programados los recordatorios para volver: al abrir la app y cada vez que vuelve a
 * primer plano se empujan un día más, y al apagar el ajuste se cancelan.
 */
export function useComeBackReminders() {
  const { t } = useTranslation();
  const enabled = usePreferences((s) => s.comeBack);
  useEffect(() => {
    const pillars: readonly string[] = compiledPillars();
    const texts = TOPICS.filter((topic) => pillars.includes(topic)).map((topic) =>
      t(`center.comeBack.${topic}`),
    );
    const plan = () => void scheduleComeBack(texts, enabled).catch(() => undefined);
    plan();
    const sub = AppState.addEventListener('change', (state) => state === 'active' && plan());
    return () => sub.remove();
  }, [enabled, t]);
}
