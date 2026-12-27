import {
  HOURLY_MAX_CENTS,
  JOB_CATEGORIES,
  JOB_CONTRACTS,
  JOB_DESCRIPTION_MAX,
  JOB_PROVINCES,
  JOB_QUESTIONS_MAX,
  JOB_SCHEDULES,
  JOB_SKILLS_MAX,
  JOB_TITLE_MAX,
  JobCreateSchema,
  salaryFloorCents,
  type JobCategory,
  type JobContract,
  type JobProvince,
  type JobSchedule,
} from '@lumen/contracts';
import { SecurityAlert, Text, TextField, space } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { EditScreen } from '@/shell/EditScreen';
import { Choice } from '@/shell/Choice';
import { useEuros } from '@/purchases/useEuros';
import { dayFromToday } from '@/shell/calendarDay';
import { euroCents } from '@/shell/euroCents';
import { isoDay, maskDay } from '@/shell/masks';
import { trabajoApi } from './api';
import { PasskeyNeeded } from './PasskeyNeeded';
import { parseSkills, useSkillsError } from './texts';

/**
 * Publicar una oferta (m-emp-publicar; TRA-16, TRA-33): sin salario y convenio no se puede
 * guardar. Los turnos sueltos se pagan por hora; el resto, al año.
 */
export default function PublishJob() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  // Solo publica quien gestiona la empresa: con el enlace de otra no se enseña el formulario.
  const mine = useResource(trabajoApi.myCompanies);
  const company = mine.data?.companies.find((own) => own.id === id && own.role !== 'empleado');
  const foreign = mine.data ? !company : mine.missing;
  const euros = useEuros();
  const skillsError = useSkillsError();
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
  const [questions, setQuestions] = useState('');
  const [shiftDay, setShiftDay] = useState('');
  const hourly = contract === 'turno';
  const minCents = euroCents(min);
  const maxCents = max.trim() ? euroCents(max) : minCents;
  const period = hourly ? 'hora' : 'anual';
  const shiftDate = hourly ? isoDay(shiftDay) : '';
  const pastShift = shiftDate !== '' && shiftDate < dayFromToday(0);
  // Un turno suelto es siempre por horas; la jornada solo se elige en lo demás.
  const hoursOf = hourly ? 'horas' : schedule;
  const floor = salaryFloorCents({ schedule: hoursOf, period }, shiftDate || dayFromToday(0));
  const tooLow = minCents !== null && minCents < floor;
  const salaryError = {
    min: tooLow ? t('trabajo.salaryFloor', { amount: euros(floor) }) : undefined,
    max:
      minCents !== null && maxCents !== null && maxCents < minCents
        ? t('trabajo.salaryOrder')
        : hourly && maxCents !== null && maxCents > HOURLY_MAX_CENTS
          ? t('trabajo.salaryCeiling', { amount: euros(HOURLY_MAX_CENTS) })
          : undefined,
  };
  const body = JobCreateSchema.safeParse({
    title,
    description,
    category,
    province,
    schedule: hoursOf,
    contract,
    shiftDate: shiftDate || null,
    salary: { minCents, maxCents, period, agreement },
    skills: parseSkills(skills),
    // Preguntas de respuesta libre, una por línea (TRA-15).
    questions: questions
      .split('\n')
      .map((text) => text.trim())
      .filter((text) => text.length >= 2)
      .slice(0, JOB_QUESTIONS_MAX)
      .map((text) => ({ text, options: null })),
  });
  // Lo obligatorio que aún está vacío se nombra junto al botón apagado.
  const lacking = [
    title.trim() ? null : t('trabajo.jobTitle'),
    description.trim() ? null : t('trabajo.jobDescription'),
    hourly && !shiftDate ? t('trabajo.shiftDay') : null,
    minCents === null ? t(hourly ? 'trabajo.salaryMinHour' : 'trabajo.salaryMinYear') : null,
    agreement.trim() ? null : t('trabajo.agreement'),
  ].filter(Boolean);
  const save = useAction(async () => {
    if (!body.success) return;
    await trabajoApi.publish(id, body.data);
    router.back();
  });
  return (
    <EditScreen
      title={t('trabajo.publish')}
      save={save}
      canSave={body.success && !tooLow && !pastShift}
      saveLabel={t('trabajo.publish')}
      missing={foreign}
      hint={lacking.length ? t('trabajo.lacking', { fields: lacking.join(', ') }) : undefined}
    >
      {company ? (
        <Text tone="inkMuted">{t('trabajo.publishAs', { name: company.name })}</Text>
      ) : null}
      {save.errorCode === 'PASSKEY_REQUIRED' ? <PasskeyNeeded /> : null}
      {save.errorCode === 'CONTENT_REJECTED' ? (
        <SecurityAlert
          tone="danger"
          title={t('trabajo.rejected')}
          text={t('trabajo.rejectedText')}
        />
      ) : null}
      <TextField
        label={t('trabajo.jobTitle')}
        autoCorrect={false}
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
      {hourly ? (
        <TextField
          label={t('trabajo.shiftDay')}
          help={t('trabajo.deal.startsHelp')}
          value={shiftDay}
          onChangeText={(text) => setShiftDay(maskDay(text))}
          keyboardType="number-pad"
          maxLength={10}
          error={pastShift ? t('trabajo.shiftDayError') : undefined}
        />
      ) : null}
      <View style={{ flexDirection: 'row', gap: space[3] }}>
        <View style={{ flex: 1 }}>
          <TextField
            label={t(hourly ? 'trabajo.salaryMinHour' : 'trabajo.salaryMinYear')}
            value={min}
            onChangeText={setMin}
            keyboardType="decimal-pad"
            maxLength={10}
            error={salaryError.min}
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
            error={salaryError.max}
          />
        </View>
      </View>
      <TextField
        label={t('trabajo.agreement')}
        autoCorrect={false}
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
      {hourly ? null : (
        <Choice
          title={t('trabajo.scheduleLabel')}
          options={JOB_SCHEDULES}
          value={schedule}
          label={(item) => t(`trabajo.schedule.${item}`)}
          onChange={setSchedule}
        />
      )}
      <TextField
        label={t('trabajo.skills')}
        autoCorrect={false}
        help={t('trabajo.skillsHelp')}
        error={skillsError(skills, JOB_SKILLS_MAX)}
        value={skills}
        onChangeText={setSkills}
        autoCapitalize="none"
        maxLength={300}
      />
      <TextField
        label={t('trabajo.questions')}
        help={t('trabajo.questionsHelp', { max: JOB_QUESTIONS_MAX })}
        value={questions}
        onChangeText={setQuestions}
        maxLength={800}
        multiline
      />
    </EditScreen>
  );
}
