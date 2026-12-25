import { Button, EmptyState, ThemeProvider } from '@lumen/ui';
import type { ErrorBoundaryProps } from 'expo-router';
import { I18nextProvider, useTranslation } from 'react-i18next';
import { HeroScreen } from './HeroScreen';
import { i18n } from './i18n';

function Message({ retry }: Pick<ErrorBoundaryProps, 'retry'>) {
  const { t } = useTranslation();
  return (
    <HeroScreen actions={<Button label={t('common.retry')} block onPress={() => void retry()} />}>
      <EmptyState icon="alerta" title={t('errors.crash')} text={t('errors.crashText')} />
    </HeroScreen>
  );
}

/**
 * Lo que se ve si una pantalla falla al pintarse, en vez de quedarse en blanco. Lleva sus propios
 * proveedores porque sustituye también a los de la raíz.
 */
export function CrashScreen({ retry }: ErrorBoundaryProps) {
  return (
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <Message retry={retry} />
      </ThemeProvider>
    </I18nextProvider>
  );
}
