import {
  ALLERGENS,
  DIETS,
  DishInputSchema,
  ORDER_NOTE_MAX,
  type Allergen,
  type Diet,
} from '@lumen/contracts';
import { SecurityAlert, TextField } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { MultiChoice } from '@/shell/Choice';
import { EditScreen } from '@/shell/EditScreen';
import { euroCents } from '@/shell/euroCents';
import { comidaApi } from './api';

/**
 * Un plato nuevo en la carta (COM-28). Los alérgenos se declaran aquí y salen en la ficha del
 * plato (COM-23): lo que no se marca se publica como «no contiene».
 */
export default function AddDish() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [section, setSection] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [allergens, setAllergens] = useState<Allergen[]>([]);
  const [traces, setTraces] = useState<Allergen[]>([]);
  const [diets, setDiets] = useState<Diet[]>([]);
  const body = DishInputSchema.safeParse({
    section,
    name,
    description,
    priceCents: euroCents(price),
    allergens,
    traces: traces.filter((item) => !allergens.includes(item)),
    diets,
  });
  const save = useAction(async () => {
    if (!body.success) return;
    await comidaApi.addDish(id, body.data);
    router.back();
  });
  const allergenLabel = (item: Allergen) => t(`comida.allergen.${item}`);
  return (
    <EditScreen title={t('comida.owner.addDish')} save={save} canSave={body.success}>
      <TextField
        label={t('comida.owner.dishName')}
        value={name}
        onChangeText={setName}
        maxLength={60}
      />
      <TextField
        label={t('comida.owner.section')}
        help={t('comida.owner.sectionHelp')}
        value={section}
        onChangeText={setSection}
        maxLength={30}
      />
      <TextField
        label={t('comida.owner.price')}
        value={price}
        onChangeText={setPrice}
        keyboardType="decimal-pad"
        maxLength={6}
      />
      <TextField
        label={t('comida.owner.dishAbout')}
        value={description}
        onChangeText={setDescription}
        maxLength={ORDER_NOTE_MAX}
        multiline
      />
      <SecurityAlert
        title={t('comida.owner.allergensTitle')}
        text={t('comida.owner.allergensHelp')}
      />
      <MultiChoice
        title={t('comida.allergens')}
        options={ALLERGENS}
        values={allergens}
        label={allergenLabel}
        onChange={setAllergens}
      />
      <MultiChoice
        title={t('comida.owner.traces')}
        options={ALLERGENS}
        values={traces}
        label={allergenLabel}
        onChange={setTraces}
      />
      <MultiChoice
        title={t('comida.owner.diets')}
        options={DIETS}
        values={diets}
        label={(item) => t(`comida.diet.${item}`)}
        onChange={setDiets}
      />
    </EditScreen>
  );
}
