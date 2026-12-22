import {
  JOB_CATEGORIES,
  JOB_CONTRACTS,
  JOB_DESCRIPTION_MAX,
  JOB_PROVINCES,
  JOB_SCHEDULES,
  JOB_SKILLS_MAX,
  JOB_TITLE_MAX,
  JobCreateSchema,
  type JobCategory,
  type JobContract,
  type JobProvince,
  type JobSchedule,
} from '@lumen/contracts';
import { Chip, SecurityAlert, TextField, space } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { EditScreen } from '@/shell/EditScreen';
import { HorizontalRow } from '@/shell/HorizontalRow';
import { SectionTitle } from '@/shell/ListSection';
import { trabajoApi } from './api';

/** «19.500» o «11,50» → céntimos enteros; `null` si no es un importe. */
function cents(text: string): number | null {
  const clean = text.trim().replace(/\./g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

function Choice<T extends string>({
  title,
  options,
  value,
  label,
  onChange,
}: {
  title: string;
  options: readonly T[];
  value: T;
  label: (option: T) => string;
  onChange: (option: T) => void;
}) {
  return (
    <View style={{ gap: space[2] }} accessibilityRole="radiogroup" accessibilityLabel={title}>
      <SectionTitle>{title}</SectionTitle>
      <HorizontalRow>
        {options.map((option) => (
          <Chip
            key={option}
            label={label(option)}
            selected={value === option}
            onPress={() => onChange(option)}
          />
        ))}
      </HorizontalRow>
    </View>
  );
}

/**
 * Publicar una oferta (m-emp-publicar; TRA-16, TRA-33): sin salario y convenio no se puede
 * guardar. Los turnos sueltos se pagan por hora; el resto, al año.
 */
export default function PublishJob() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<JobCategory>('hosteleria');
  const [province, setProvince] = useState<JobProvince>('barcelona');
  const [schedule, setSchedule] = useState<JobSchedule>('completa');
  const [contract, setContract] = useState<JobContract>('indefinido');
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');
  const [agreement, setAgreement] = useState('');
  const [skills, setSkills] = useState('');
  const minCents = cents(min);
  const body = JobCreateSchema.safeParse({
    title,
    description,
    category,
    province,
    schedule,
    contract,
    salary: {
      minCents,
      maxCents: max.trim() ? cents(max) : minCents,
      period: contract === 'turno' ? 'hora' : 'anual',
      agreement,
    },
    skills: skills
      .split(',')
      .map((skill) => skill.trim())
      .filter((skill) => skill.length >= 2)
      .slice(0, JOB_SKILLS_MAX),
    questions: [],
  });
  const save = useAction(async () => {
    if (!body.success) return;
    await trabajoApi.publish(id, body.data);
    router.back();
  });
  const hourly = contract === 'turno';
  return (
    <EditScreen title={t('trabajo.publish')} save={save} canSave={body.success}>
      {save.errorCode === 'FORBIDDEN' ? (
        <SecurityAlert
          tone="danger"
          title={t('trabajo.rejected')}
          text={t('trabajo.rejectedText')}
        />
      ) : null}
      <TextField
        label={t('trabajo.jobTitle')}
        value={title}
        onChangeText={setTitle}
        maxLength={JOB_TITLE_MAX}
      />
      <TextField
        label={t('trabajo.jobDescription')}
        help={t('trabajo.jobDescriptionHelp')}
        value={description}
        onChangeText={setDescription}
        maxLength={JOB_DESCRIPTION_MAX}
        multiline
      />
      <Choice
        title={t('trabajo.contractLabel')}
        options={JOB_CONTRACTS}
        value={contract}
        label={(item) => t(`trabajo.contract.${item}`)}
        onChange={setContract}
      />
      <View style={{ flexDirection: 'row', gap: space[3] }}>
        <View style={{ flex: 1 }}>
          <TextField
            label={t(hourly ? 'trabajo.salaryMinHour' : 'trabajo.salaryMinYear')}
            value={min}
            onChangeText={setMin}
            keyboardType="decimal-pad"
            maxLength={10}
          />
        </View>
        <View style={{ flex: 1 }}>
          <TextField
            label={t('trabajo.salaryMax')}
            help={t('trabajo.salaryMaxHelp')}
            value={max}
            onChangeText={setMax}
            keyboardType="decimal-pad"
            maxLength={10}
          />
        </View>
      </View>
      <TextField
        label={t('trabajo.agreement')}
        help={t('trabajo.agreementHelp')}
        value={agreement}
        onChangeText={setAgreement}
        maxLength={120}
      />
      <Choice
        title={t('trabajo.categoryLabel')}
        options={JOB_CATEGORIES}
        value={category}
        label={(item) => t(`trabajo.category.${item}`)}
        onChange={setCategory}
      />
      <Choice
        title={t('trabajo.whereLabel')}
        options={JOB_PROVINCES}
        value={province}
        label={(item) => t(`trabajo.province.${item}`)}
        onChange={setProvince}
      />
      <Choice
        title={t('trabajo.scheduleLabel')}
        options={JOB_SCHEDULES}
        value={schedule}
        label={(item) => t(`trabajo.schedule.${item}`)}
        onChange={setSchedule}
      />
      <TextField
        label={t('trabajo.skills')}
        help={t('trabajo.skillsHelp')}
        value={skills}
        onChangeText={setSkills}
        autoCapitalize="none"
        maxLength={300}
      />
    </EditScreen>
  );
}
