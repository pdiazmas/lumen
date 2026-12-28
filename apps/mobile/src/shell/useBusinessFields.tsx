import {
  BusinessInputSchema,
  FoodBusinessInputSchema,
  HEALTH_REGISTRY_MAX,
  LEGAL_NAME_MAX,
  TAX_ID_MAX,
  type Business,
} from '@lumen/contracts';
import { Text, TextField, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { SectionTitle } from './ListSection';
import { useFieldErrors } from './useFieldErrors';

/**
 * Quién vende, para abrir un negocio o corregirlo (NUC-06): lo que se manda (`input`), si ya está
 * completo (`filled`) y sus campos. Un restaurante (`food`) da también su registro sanitario.
 */
export function useBusinessFields(saved: Business | null | undefined, food = false) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState({
    legalName: saved?.legalName ?? '',
    taxId: saved?.taxId ?? '',
    email: saved?.email ?? '',
    healthRegistry: saved?.healthRegistry ?? '',
  });
  const { healthRegistry, ...seller } = draft;
  const input = food ? { ...seller, healthRegistry } : seller;
  const parsed = (food ? FoodBusinessInputSchema : BusinessInputSchema).safeParse(input);
  const check = useFieldErrors(parsed.error?.issues);
  const field = (name: keyof typeof draft) => ({
    label: t(`business.${name}`),
    value: draft[name],
    onChangeText: (text: string) => setDraft({ ...draft, [name]: text }),
    ...check(name, t(`business.${name}Error`)),
  });
  const fields = (
    <View style={{ gap: space[3] }}>
      <SectionTitle>{t('business.title')}</SectionTitle>
      <Text variant="bodySm" tone="inkMuted">
        {t('business.intro')}
      </Text>
      <TextField {...field('legalName')} maxLength={LEGAL_NAME_MAX} />
      <TextField
        {...field('taxId')}
        maxLength={TAX_ID_MAX}
        autoCapitalize="characters"
        autoCorrect={false}
      />
      <TextField
        {...field('email')}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
      />
      {food ? (
        <TextField
          {...field('healthRegistry')}
          help={t('business.healthRegistryHelp')}
          maxLength={HEALTH_REGISTRY_MAX}
          autoCorrect={false}
        />
      ) : null}
    </View>
  );
  return { input, filled: parsed.success, fields };
}
