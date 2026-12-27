import {
  COMPANY_NAME_MAX,
  JOB_CATEGORIES,
  type JobCategory,
  type MyCompany,
} from '@lumen/contracts';
import { Button, Sheet, StatusText, Text, TextField } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { Choice } from '@/shell/Choice';
import { trabajoApi } from './api';
import { Lacking } from './Lacking';
import { NeedProfile } from './NeedProfile';
import { PasskeyNeeded } from './PasskeyNeeded';

/** Los datos públicos de una empresa: crear una nueva o corregir `company` (EMP-01, TRA-22). */
export function CompanySheet({
  visible,
  company,
  onSaved,
  onClose,
}: {
  /** Cerrada, conserva lo escrito. */
  visible: boolean;
  company?: MyCompany;
  onSaved: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(company?.name ?? '');
  const [city, setCity] = useState(company?.city ?? '');
  const [description, setDescription] = useState(company?.description ?? '');
  const [sector, setSector] = useState<JobCategory>(company?.sector ?? 'hosteleria');
  const save = useAction(
    async () => {
      const body = { name, city, description, sector };
      await (company ? trabajoApi.updateCompany(company.id, body) : trabajoApi.createCompany(body));
      onSaved();
    },
    { LIMIT_REACHED: 'trabajo.companyLimit', CONTENT_REJECTED: 'trabajo.errors.companyName' },
  );
  return (
    <Sheet
      visible={visible}
      busy={save.busy}
      title={t(company ? 'trabajo.editCompany' : 'trabajo.newCompany')}
      onClose={onClose}
    >
      {company?.verified ? (
        <Text tone="inkMuted">{t('trabajo.verifiedName', { name: company.name })}</Text>
      ) : (
        <TextField
          label={t('trabajo.companyName')}
          value={name}
          onChangeText={setName}
          maxLength={COMPANY_NAME_MAX}
        />
      )}
      <TextField label={t('trabajo.city')} value={city} onChangeText={setCity} maxLength={60} />
      <Choice
        title={t('trabajo.categoryLabel')}
        options={JOB_CATEGORIES}
        value={sector}
        label={(item) => t(`trabajo.category.${item}`)}
        onChange={setSector}
      />
      <TextField
        label={t('trabajo.companyAbout')}
        value={description}
        onChangeText={setDescription}
        maxLength={600}
        multiline
      />
      {save.errorCode === 'PASSKEY_REQUIRED' ? (
        <PasskeyNeeded onGo={onClose} />
      ) : save.errorCode === 'PROFILE_REQUIRED' ? (
        <NeedProfile text={t('trabajo.needProfileCompany')} onGo={onClose} />
      ) : (
        <StatusText message={save.error} />
      )}
      <Lacking
        fields={[
          name.trim() ? '' : t('trabajo.companyName'),
          city.trim() ? '' : t('trabajo.city'),
        ].filter(Boolean)}
      />
      <Button
        label={t(company ? 'common.save' : 'trabajo.createCompany')}
        block
        loading={save.busy}
        onPress={name.trim() && city.trim() ? () => void save.run() : undefined}
      />
    </Sheet>
  );
}
