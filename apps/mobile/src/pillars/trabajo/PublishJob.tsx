import { useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { trabajoApi } from './api';
import { JobForm } from './JobForm';

/**
 * Publicar una oferta (m-emp-publicar; TRA-16) o, con `oferta`, corregir una abierta (D-240). Con
 * `copiar`, la nueva parte de otra: el turno de cada semana no se escribe entero otra vez. Solo quien
 * gestiona la empresa: con el enlace de otra no se enseña el formulario.
 */
export default function PublishJob() {
  const { t } = useTranslation();
  const { id, oferta, copiar } = useLocalSearchParams<{
    id: string;
    oferta?: string;
    copiar?: string;
  }>();
  const from = oferta ?? copiar;
  const { data, failed, missing, reload } = useResource(
    useCallback(async () => {
      const [{ companies }, job] = await Promise.all([
        trabajoApi.myCompanies(),
        from ? trabajoApi.job(from) : undefined,
      ]);
      const company = companies.find((own) => own.id === id && own.role !== 'empleado');
      return { company, job };
    }, [id, from]),
  );
  if (data?.company)
    return <JobForm company={data.company} job={data.job} copy={!oferta && Boolean(copiar)} />;
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
      missing={missing || Boolean(data)}
      header={
        <ScreenHeader
          title={t(oferta ? 'trabajo.editJob' : copiar ? 'trabajo.repeatJob' : 'trabajo.publish')}
          leading={<BackButton />}
        />
      }
    >
      {null}
    </Screen>
  );
}
