import { Button, SecurityAlert } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useFormatDate } from '@/shell/useFormatDate';
import { activeDate, DATE_FORMAT, datePhase } from './datePlan';

/**
 * La cita avisada y el acceso a pedir ayuda (CIT-23). Está en el móvil: sale en la portada de Citas
 * pase lo que pase, también sin conexión o con el perfil retirado o borrado.
 */
export function DateNotice() {
  const { t } = useTranslation();
  const when = useFormatDate(DATE_FORMAT);
  const { data: date } = useFocusedResource(activeDate);
  if (!date) return null;
  const phase = datePhase(date);
  return (
    <SecurityAlert
      tone={phase === 'over' ? 'info' : 'success'}
      title={t(`citas.datePhase.${phase}`)}
      text={t('citas.dateWith', { name: date.matchName, when: when(date.startsAt) })}
      actions={
        <Button
          label={t('citas.open')}
          variant="solid"
          small
          onPress={() => router.push('/citas/cita-en-curso')}
        />
      }
    />
  );
}
