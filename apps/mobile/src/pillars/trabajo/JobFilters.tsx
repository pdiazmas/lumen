import {
  JOB_CONTRACTS,
  JOB_PROVINCES,
  type JobContract,
  type JobProvince,
  type JobQuery,
} from '@lumen/contracts';
import { Button, Sheet, TextField } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Choice } from '@/shell/Choice';
import { euroCents, euroText } from '@/shell/euroCents';

/** Los filtros que no caben en la portada: dónde, qué contrato y desde qué sueldo (TRA-05). */
export type MoreFilters = Pick<JobQuery, 'province' | 'contract' | 'minSalaryCents'>;

const ANY = 'any';
/** La opción «Cualquiera» delante de las demás: elegirla quita el filtro. */
const withAny = <T extends string>(options: readonly T[]) => [ANY, ...options] as const;

export function JobFilters({
  value,
  hourly,
  onApply,
  onClose,
}: {
  value: MoreFilters;
  /** Ya se buscan trabajos por horas. */
  hourly: boolean;
  onApply: (filters: MoreFilters) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [province, setProvince] = useState<JobProvince | typeof ANY>(value.province ?? ANY);
  const [contract, setContract] = useState<JobContract | typeof ANY>(value.contract ?? ANY);
  const [salary, setSalary] = useState(value.minSalaryCents ? euroText(value.minSalaryCents) : '');
  // Los turnos se pagan por horas: un mínimo anual no les encaja a ninguno.
  const yearly = contract !== 'turno' && !hourly;
  const minSalaryCents = yearly ? euroCents(salary) : null;
  // Una cifra que no se entiende no puede quitar el filtro sin decirlo.
  const wrong = yearly && salary.trim() !== '' && minSalaryCents === null;
  return (
    <Sheet visible title={t('trabajo.filters')} onClose={onClose}>
      <Choice
        title={t('trabajo.whereLabel')}
        options={withAny(JOB_PROVINCES)}
        value={province}
        label={(item) => (item === ANY ? t('trabajo.any') : t(`trabajo.province.${item}`))}
        onChange={setProvince}
      />
      <Choice
        title={t('trabajo.contractLabel')}
        options={withAny(JOB_CONTRACTS)}
        value={contract}
        label={(item) => (item === ANY ? t('trabajo.any') : t(`trabajo.contract.${item}`))}
        onChange={setContract}
      />
      {yearly ? (
        <TextField
          label={t('trabajo.salaryFrom')}
          value={salary}
          onChangeText={setSalary}
          keyboardType="decimal-pad"
          maxLength={10}
          error={wrong ? t('trabajo.salaryWrong') : undefined}
        />
      ) : null}
      <Button
        label={t('trabajo.applyFilters')}
        block
        onPress={
          wrong
            ? undefined
            : () =>
                onApply({
                  ...(province === ANY ? {} : { province }),
                  ...(contract === ANY ? {} : { contract }),
                  ...(minSalaryCents ? { minSalaryCents } : {}),
                })
        }
      />
      <Button label={t('trabajo.clearFilters')} variant="ghost" block onPress={() => onApply({})} />
    </Sheet>
  );
}
