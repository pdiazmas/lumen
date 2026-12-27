import {
  DISH_NAME_MAX,
  MENU_SECTION_MAX,
  ALLERGENS,
  DIETS,
  DISH_PRICE_MAX_CENTS,
  DishInputSchema,
  ORDER_NOTE_MAX,
  dietClashes,
  type Allergen,
  type Diet,
  type OwnedDish,
} from '@lumen/contracts';
import { Button, SecurityAlert, Text, TextField } from '@lumen/ui';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { unlessGone } from '@/api/unlessGone';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { MultiChoice } from '@/shell/Choice';
import { EditScreen } from '@/shell/EditScreen';
import { euroCents, euroText } from '@/shell/euroCents';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { useFieldErrors } from '@/shell/useFieldErrors';
import { useUnsaved } from '@/shell/useUnsaved';
import { comidaApi } from './api';

const SAVE_ERRORS = { CONFLICT: 'comida.owner.menuFull' };

/**
 * Un plato nuevo en la carta o, con `plato`, la corrección de uno que ya está (COM-28). Los
 * alérgenos se declaran aquí y salen en la ficha del plato (COM-23): lo que no se marca se publica
 * como «no contiene».
 */
export default function AddDish() {
  const { t } = useTranslation();
  const { id, plato } = useLocalSearchParams<{ id: string; plato?: string }>();
  const { data, failed, missing, reload } = useResource(
    // El panel solo responde a quien lleva el local: con un enlace a uno ajeno no hay formulario.
    useCallback(() => comidaApi.panel(id), [id]),
  );
  const dish = data?.dishes.find((item) => item.id === plato);
  if (!data || (plato && !dish)) {
    return (
      <Screen
        header={
          <ScreenHeader
            title={t(plato ? 'comida.owner.editDish' : 'comida.owner.addDish')}
            leading={<BackButton />}
          />
        }
        failed={failed}
        loading={!failed}
        // Con la carta delante y sin ese plato, es que ya no está.
        missing={missing || !!data}
        onRefresh={reload}
      >
        {null}
      </Screen>
    );
  }
  return <DishForm restaurantId={id} dish={dish} />;
}

function DishForm({ restaurantId, dish }: { restaurantId: string; dish?: OwnedDish }) {
  const { t } = useTranslation();
  const [section, setSection] = useState(dish?.section ?? '');
  const [name, setName] = useState(dish?.name ?? '');
  const [description, setDescription] = useState(dish?.description ?? '');
  const [price, setPrice] = useState(dish ? euroText(dish.priceCents) : '');
  const [allergens, setAllergens] = useState<Allergen[]>(dish?.allergens ?? []);
  const [traces, setTraces] = useState<Allergen[]>(dish?.traces ?? []);
  const [diets, setDiets] = useState<Diet[]>(dish?.diets ?? []);
  const [removing, setRemoving] = useState(false);
  const labels = { allergens, traces: traces.filter((item) => !allergens.includes(item)), diets };
  const body = DishInputSchema.safeParse({
    section,
    name,
    description,
    priceCents: euroCents(price),
    ...labels,
  });
  const written = JSON.stringify([section, name, description, price, allergens, traces, diets]);
  const [initial] = useState(written);
  const { exit, sheet } = useUnsaved(written !== initial);
  const check = useFieldErrors(body.error?.issues);
  const clashes = dietClashes(labels);
  const save = useAction(async () => {
    if (!body.success) return;
    await (dish
      ? comidaApi.updateDish(dish.id, body.data)
      : comidaApi.addDish(restaurantId, body.data));
    exit();
  }, SAVE_ERRORS);
  const allergenLabel = (item: Allergen) => t(`comida.allergen.${item}`);
  return (
    <EditScreen
      title={t(dish ? 'comida.owner.editDish' : 'comida.owner.addDish')}
      save={save}
      canSave={body.success}
      changed={written !== initial}
    >
      {sheet}
      <TextField
        label={t('comida.owner.dishName')}
        value={name}
        onChangeText={setName}
        maxLength={DISH_NAME_MAX}
        {...check('name', t('comida.owner.dishNameError'))}
      />
      <TextField
        label={t('comida.owner.section')}
        help={t('comida.owner.sectionHelp')}
        value={section}
        onChangeText={setSection}
        maxLength={MENU_SECTION_MAX}
        {...check('section', t('comida.owner.sectionError'))}
      />
      <TextField
        label={t('comida.owner.price')}
        value={price}
        onChangeText={setPrice}
        keyboardType="decimal-pad"
        maxLength={6}
        {...check('priceCents', t('comida.owner.priceError', { max: DISH_PRICE_MAX_CENTS / 100 }))}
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
        spoken={(item) => t('comida.owner.containsOne', { name: allergenLabel(item) })}
        onChange={setAllergens}
      />
      <MultiChoice
        title={t('comida.owner.traces')}
        options={ALLERGENS}
        values={labels.traces}
        label={allergenLabel}
        spoken={(item) => t('comida.owner.tracesOne', { name: allergenLabel(item) })}
        onChange={setTraces}
      />
      <MultiChoice
        title={t('comida.owner.diets')}
        options={DIETS}
        values={diets}
        label={(item) => t(`comida.diet.${item}`)}
        onChange={setDiets}
      />
      {clashes.map((diet) => (
        <Text key={diet} tone="danger">
          {t(`comida.owner.dietClash.${diet}`)}
        </Text>
      ))}
      {dish ? (
        <Button
          label={t('comida.owner.removeDish')}
          variant="danger"
          block
          onPress={() => setRemoving(true)}
        />
      ) : null}
      {dish && removing ? (
        <ConfirmSheet
          title={t('comida.owner.removeDish')}
          text={t('comida.owner.removeDishText', { name: dish.name })}
          danger
          onConfirm={async () => {
            await unlessGone(comidaApi.removeDish(dish.id));
            exit();
          }}
          onClose={() => setRemoving(false)}
        />
      ) : null}
    </EditScreen>
  );
}
