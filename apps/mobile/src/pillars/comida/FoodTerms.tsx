import { Button } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

/** Las condiciones de Comida, a mano antes de pagar y de abrir un restaurante (R5A-08). */
export function FoodTerms() {
  const { t } = useTranslation();
  return (
    <View style={{ alignItems: 'flex-start' }}>
      <Button
        label={t('comida.terms')}
        variant="ghost"
        small
        onPress={() =>
          router.push({ pathname: '/legal/[doc]', params: { doc: 'terminos', pilar: 'comida' } })
        }
      />
    </View>
  );
}
