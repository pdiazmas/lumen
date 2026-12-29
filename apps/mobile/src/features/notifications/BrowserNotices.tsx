import { StatusText, Switch } from '@lumen/ui';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  browserCanNotify,
  resumeBrowserNotices,
  turnOffBrowserNotices,
  turnOnBrowserNotices,
} from '@/shell/browserNotices';
import { ListSection } from '@/shell/ListSection';

/** Los avisos del navegador (NUC-16, D-294): el permiso se pide al encenderlos. */
export function BrowserNotices() {
  const { t } = useTranslation();
  const [possible] = useState(browserCanNotify);
  const [on, setOn] = useState(false);
  const [failed, setFailed] = useState(false);
  const [denied, setDenied] = useState(() => possible && Notification.permission === 'denied');
  useEffect(() => {
    void resumeBrowserNotices().then(setOn, () => undefined);
  }, []);

  const change = async (next: boolean) => {
    setFailed(false);
    try {
      if (next) {
        const allowed = await turnOnBrowserNotices();
        setOn(allowed);
        setDenied(!allowed);
      } else {
        await turnOffBrowserNotices();
        setOn(false);
      }
    } catch {
      setFailed(true);
    }
  };

  const text = !possible ? 'unsupported' : denied ? 'denied' : on ? 'on' : 'off';
  return (
    <ListSection title={t('safety.browser.title')}>
      <Switch
        label={t('safety.away.row')}
        description={t(`safety.browser.${text}`)}
        value={on}
        disabled={!possible}
        onChange={(next) => void change(next)}
        last
      />
      <StatusText message={failed ? t('safety.browser.failed') : null} />
    </ListSection>
  );
}
