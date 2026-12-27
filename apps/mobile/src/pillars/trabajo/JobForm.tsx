import {
  HOURLY_MAX_CENTS,
  JOB_AGREEMENT_MIN,
  JOB_CATEGORIES,
  JOB_CONTRACTS,
  JOB_DESCRIPTION_MAX,
  JOB_PROVINCES,
  JOB_QUESTIONS_MAX,
  JOB_QUESTION_MAX,
  JOB_SCHEDULES,
  JOB_SKILLS_MAX,
  JOB_TITLE_MAX,
  JobCreateSchema,
  SHIFT_HOURS_MAX,
  START_MAX_DAYS,
  ShiftTimeSchema,
  isShiftOver,
  mayExclude,
  offerTexts,
  SHIFT_PLACE_MAX,
  salaryFloorCents,
  type Job,
  type JobContract,
  type MyCompany,
} from '@lumen/contracts';
import { SecurityAlert, Text, TextField, announce, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useEuros } from '@/purchases/useEuros';
import { Choice } from '@/shell/Choice';
import { EditScreen } from '@/shell/EditScreen';
import { euroCents, euroText } from '@/shell/euroCents';
import { isRealDay, isoDay, maskDay, maskTime } from '@/shell/masks';
import { useUnsaved } from '@/shell/useUnsaved';
import { trabajoApi } from './api';
import { PasskeyNeeded } from './PasskeyNeeded';
import { ShiftHints } from './ShiftHints';
import { parseSkills, useSkillsError } from './texts';
import { workToday } from './today';

/** Un separador a medio escribir, «14,», no es un error todavía. */
const typedCents = (text: string) => euroCents(text.replace(/[.,]$/, ''));
const isClock = (text: string) => ShiftTimeSchema.safeParse(text).success;

/** Dos campos en fila; si no caben con holgura, uno debajo de otro. */
const PAIR = { flexDirection: 'row', flexWrap: 'wrap', gap: space[3] } as const;
const PAIRED = { flexGrow: 1, flexBasis: 150 } as const;

/** Lo escrito en el formulario, tal cual: así se compara con lo que había al abrirlo. */
const fieldsOf = (company: MyCompany, job?: Job, copy = false) => ({
  title: job?.title ?? '',
  description: job?.description ?? '',
  category: job?.category ?? company.sector,
  // Sin elegir: una provincia puesta de antemano se publicaba sin mirarla.
  province: job?.province ?? null,
  schedule: job?.schedule ?? ('completa' as const),
  contract: job?.contract ?? ('indefinido' as const),
  min: job ? euroText(job.salary.minCents) : '',
  max: job && job.salary.maxCents !== job.salary.minCents ? euroText(job.salary.maxCents) : '',
  agreement: job?.salary.agreement ?? '',
  skills: job?.skills.join(', ') ?? '',
  questions: job?.questions.map((question) => question.text).join('\n') ?? '',
  // Repetir una oferta es para otro día: el de la anterior no vale.
  shiftDay: (!copy && job?.shiftDate?.split('-').reverse().join('/')) || '',
  startsAt: job?.shiftPlan?.startsAt ?? '',
  hours: job?.shiftPlan ? String(job.shiftPlan.hours) : '',
  place: job?.shiftPlan?.place ?? '',
});
type Fields = ReturnType<typeof fieldsOf>;

/**
 * El formulario de una oferta (TRA-16, TRA-33): sin salario y convenio no se puede guardar. Los
 * turnos sueltos se pagan por hora y llevan su día, hora y duración; el resto, al año. Con gente
 * inscrita no se enseña lo que ya no se puede cambiar.
 */
export function JobForm({
  company,
  job: from,
  copy = false,
}: {
  company: MyCompany;
  /** La que se corrige o, con `copy`, la que se repite. */
  job?: Job;
  copy?: boolean;
}) {
  const job = copy ? undefined : from;
  const { t } = useTranslation();
  const euros = useEuros();
  const skillsError = useSkillsError();
  const [initial] = useState(() => fieldsOf(company, from, copy));
  const [fields, setFields] = useState(initial);
  const edit =
    <K extends keyof Fields>(key: K) =>
    (value: Fields[K]) =>
      setFields((now) => ({ ...now, [key]: value }));
  const { title, description, province, contract, skills, agreement, startsAt, hours } = fields;
  const locked = (job?.applicants ?? 0) > 0;
  const hourly = contract === 'turno';
  // Las ofertas antiguas no llevaban la hora del turno: aunque haya inscritos se puede completar.
  const lockedPlan = locked && Boolean(job?.shiftPlan);
  const minCents = typedCents(fields.min);
  const maxCents = fields.max.trim() ? typedCents(fields.max) : minCents;
  const period = hourly ? 'hora' : 'anual';
  const shiftDate = hourly ? isoDay(fields.shiftDay) : '';
  const dayError =
    hourly && shiftDate && !isRealDay(shiftDate)
      ? t('trabajo.badDay')
      : shiftDate && (shiftDate < workToday() || shiftDate > workToday(START_MAX_DAYS))
        ? t('trabajo.deal.startsError')
        : undefined;
  // De un turno que ya acabó no se puede inscribir nadie.
  const over =
    shiftDate === workToday() &&
    isClock(startsAt) &&
    isShiftOver(shiftDate, { startsAt, hours: Number(hours) }, new Date());
  // Un turno suelto es siempre por horas; la jornada solo se elige en lo demás.
  const schedule = hourly ? 'horas' : fields.schedule;
  const floor = salaryFloorCents({ schedule, period }, shiftDate || workToday());
  const tooLow = minCents !== null && minCents < floor;
  // Quien se inscribió lo hizo por ese sueldo: solo puede subir.
  const lowered =
    locked && minCents !== null && maxCents !== null
      ? minCents < job!.salary.minCents || maxCents < job!.salary.maxCents
      : false;
  const wrongAmount = t(hourly ? 'trabajo.salaryWrongHour' : 'trabajo.salaryWrong');
  const salaryError = {
    min:
      fields.min.trim() && minCents === null
        ? wrongAmount
        : tooLow
          ? t('trabajo.salaryFloor', { amount: euros(floor) })
          : lowered
            ? t('trabajo.salaryLowered')
            : undefined,
    max:
      fields.max.trim() && maxCents === null
        ? wrongAmount
        : minCents !== null && maxCents !== null && maxCents < minCents
          ? t('trabajo.salaryOrder')
          : hourly && maxCents !== null && maxCents > HOURLY_MAX_CENTS
            ? t('trabajo.salaryCeiling', { amount: euros(HOURLY_MAX_CENTS) })
            : undefined,
  };
  const shiftHours = Number(hours);
  const badHours = hours !== '' && !(shiftHours >= 1 && shiftHours <= SHIFT_HOURS_MAX);
  const badClock = startsAt.length === 5 && !isClock(startsAt);
  // Preguntas de respuesta libre, una por línea (TRA-15). Las que ya estaban siguen igual.
  const questions = fields.questions
    .split('\n')
    .map((text) => text.trim())
    .filter(Boolean);
  const questionsError =
    questions.length > JOB_QUESTIONS_MAX
      ? t('trabajo.questionsTooMany', { max: JOB_QUESTIONS_MAX })
      : questions.some((text) => text.length < 2 || text.length > JOB_QUESTION_MAX)
        ? t('trabajo.questionLength', { max: JOB_QUESTION_MAX })
        : undefined;
  const body = JobCreateSchema.safeParse({
    title,
    description,
    category: fields.category,
    province,
    schedule,
    contract,
    shiftDate: shiftDate || null,
    ...(hourly ? { shiftPlan: { startsAt, hours: shiftHours, place: fields.place } } : {}),
    salary: { minCents, maxCents, period, agreement },
    skills: parseSkills(skills),
    questions: questions.map((text) => ({
      text,
      options: from?.questions.find((question) => question.text === text)?.options ?? null,
    })),
  });
  const said = offerTexts({
    title,
    description,
    skills: parseSkills(skills),
    shiftPlan: hourly ? { startsAt, hours: shiftHours, place: fields.place } : undefined,
    questions: questions.map((text) => ({ text, options: null })),
  });
  // Lo obligatorio que aún está vacío o a medias se nombra junto al botón apagado.
  const lacking = [
    title.trim() ? null : t('trabajo.jobTitle'),
    description.trim() ? null : t('trabajo.jobDescription'),
    hourly && !shiftDate && !dayError ? t('trabajo.shiftDay') : null,
    hourly && !isClock(startsAt) && !badClock ? t('trabajo.shift.starts') : null,
    hourly && !hours ? t('trabajo.deal.hours') : null,
    !fields.min.trim() ? t(hourly ? 'trabajo.salaryMinHour' : 'trabajo.salaryMinYear') : null,
    agreement.trim().length < JOB_AGREEMENT_MIN ? t('trabajo.agreement') : null,
    province ? null : t('trabajo.whereLabel'),
  ].filter(Boolean);
  const changed = JSON.stringify(fields) !== JSON.stringify(initial);
  const { exit, sheet } = useUnsaved(changed);
  const save = useAction(async () => {
    if (!body.success) return;
    const saved = await (job
      ? trabajoApi.updateJob(job.id, body.data)
      : trabajoApi.publish(company.id, body.data));
    announce(t(job ? 'trabajo.said.jobSaved' : 'trabajo.said.published'));
    // Volver a la oferta copiada parecería que no se ha publicado nada: se va a la nueva.
    exit(copy ? { pathname: '/trabajo/candidatos/[id]', params: { id: saved.id } } : undefined);
  });
  const action = t(job ? 'common.save' : 'trabajo.publish');
  return (
    <EditScreen
      title={t(job ? 'trabajo.editJob' : copy ? 'trabajo.repeatJob' : 'trabajo.publish')}
      save={save}
      canSave={body.success && !tooLow && !lowered && !dayError && !over}
      changed={changed}
      saveLabel={action}
      hint={lacking.length ? t('trabajo.lacking', { fields: lacking.join(', ') }) : undefined}
    >
      {sheet}
      <Text tone="inkMuted">
        {locked
          ? t('trabajo.jobLocked', { count: job!.applicants })
          : t('trabajo.publishAs', { name: company.name })}
      </Text>
      {copy ? <Text>{t(hourly ? 'trabajo.repeatShiftHint' : 'trabajo.repeatHint')}</Text> : null}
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
        onChangeText={edit('title')}
        maxLength={JOB_TITLE_MAX}
      />
      <TextField
        label={t('trabajo.jobDescription')}
        help={t('trabajo.jobDescriptionHelp')}
        value={description}
        onChangeText={edit('description')}
        maxLength={JOB_DESCRIPTION_MAX}
        multiline
      />
      {said.some(mayExclude) ? (
        <SecurityAlert title={t('trabajo.mayExclude')} text={t('trabajo.mayExcludeText')} />
      ) : null}
      {locked ? null : (
        <Choice<JobContract>
          title={t('trabajo.contractLabel')}
          options={JOB_CONTRACTS}
          value={contract}
          label={(item) => t(`trabajo.contract.${item}`)}
          onChange={edit('contract')}
        />
      )}
      {hourly ? (
        <>
          {locked ? null : (
            <TextField
              label={t('trabajo.shiftDay')}
              help={t('trabajo.deal.startsHelp')}
              value={fields.shiftDay}
              onChangeText={(text) => edit('shiftDay')(maskDay(text))}
              keyboardType="number-pad"
              maxLength={10}
              error={dayError}
            />
          )}
          {lockedPlan ? null : (
            <View style={PAIR}>
              <View style={PAIRED}>
                <TextField
                  label={t('trabajo.shift.starts')}
                  help={t('trabajo.shift.startsHelp')}
                  value={startsAt}
                  onChangeText={(text) => edit('startsAt')(maskTime(text))}
                  keyboardType="number-pad"
                  maxLength={5}
                  error={
                    badClock
                      ? t('trabajo.shift.startsHelp')
                      : over
                        ? t('trabajo.shift.over')
                        : undefined
                  }
                />
              </View>
              <View style={PAIRED}>
                <TextField
                  label={t('trabajo.deal.hours')}
                  help={t('trabajo.deal.hoursHelp', { max: SHIFT_HOURS_MAX })}
                  value={hours}
                  onChangeText={edit('hours')}
                  keyboardType="number-pad"
                  maxLength={2}
                  error={
                    badHours ? t('trabajo.deal.hoursHelp', { max: SHIFT_HOURS_MAX }) : undefined
                  }
                />
              </View>
            </View>
          )}
          {hours && !badHours && isClock(startsAt) ? (
            <ShiftHints startsAt={startsAt} hours={shiftHours} />
          ) : null}
          <TextField
            label={t('trabajo.shift.place')}
            help={t('trabajo.shift.placeHelp')}
            value={fields.place}
            onChangeText={edit('place')}
            maxLength={SHIFT_PLACE_MAX}
          />
        </>
      ) : null}
      <View style={PAIR}>
        <View style={PAIRED}>
          <TextField
            label={t(hourly ? 'trabajo.salaryMinHour' : 'trabajo.salaryMinYear')}
            value={fields.min}
            onChangeText={edit('min')}
            keyboardType="decimal-pad"
            maxLength={10}
            error={salaryError.min}
          />
        </View>
        <View style={PAIRED}>
          <TextField
            label={t('trabajo.salaryMax')}
            help={t('trabajo.salaryMaxHelp')}
            value={fields.max}
            onChangeText={edit('max')}
            keyboardType="decimal-pad"
            maxLength={10}
            error={salaryError.max}
          />
        </View>
      </View>
      {hourly && minCents && hours && !badHours ? (
        <Text>
          {t('trabajo.deal.shiftTotal', {
            count: shiftHours,
            amount: euros(shiftHours * minCents),
          })}
        </Text>
      ) : null}
      {locked ? null : (
        <>
          <TextField
            label={t('trabajo.agreement')}
            autoCorrect={false}
            help={t('trabajo.agreementHelp')}
            value={agreement}
            onChangeText={edit('agreement')}
            maxLength={120}
          />
          <Choice
            title={t('trabajo.categoryLabel')}
            options={JOB_CATEGORIES}
            value={fields.category}
            label={(item) => t(`trabajo.category.${item}`)}
            onChange={edit('category')}
          />
          <Choice
            title={t('trabajo.whereLabel')}
            options={JOB_PROVINCES}
            value={province}
            label={(item) => t(`trabajo.province.${item}`)}
            onChange={edit('province')}
          />
          {hourly ? null : (
            <Choice
              title={t('trabajo.scheduleLabel')}
              options={JOB_SCHEDULES}
              value={fields.schedule}
              label={(item) => t(`trabajo.schedule.${item}`)}
              onChange={edit('schedule')}
            />
          )}
        </>
      )}
      <TextField
        label={t('trabajo.skills')}
        autoCorrect={false}
        help={t('trabajo.skillsHelp')}
        error={skillsError(skills, JOB_SKILLS_MAX)}
        value={skills}
        onChangeText={edit('skills')}
        autoCapitalize="none"
        maxLength={300}
      />
      {locked ? null : (
        <TextField
          label={t('trabajo.questions')}
          help={t('trabajo.questionsHelp', { max: JOB_QUESTIONS_MAX })}
          value={fields.questions}
          onChangeText={edit('questions')}
          maxLength={800}
          multiline
          error={questionsError}
        />
      )}
    </EditScreen>
  );
}
