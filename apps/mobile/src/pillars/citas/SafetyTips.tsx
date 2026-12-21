import { ListItem } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';

const TIPS = ['public', 'tell', 'transport', 'money', 'drink', 'leave'] as const;

/** Consejos de seguridad para quedar con alguien de Citas (CIT-23). */
export default function SafetyTips() {
  const { t } = useTranslation();
  return (
    <Screen header={<ScreenHeader title={t('citas.tips')} leading={<BackButton />} />}>
      <View>
        {TIPS.map((tip, i) => (
          <ListItem
            key={tip}
            title={t(`citas.tipList.${tip}.title`)}
            subtitle={t(`citas.tipList.${tip}.text`)}
            last={i === TIPS.length - 1}
          />
        ))}
      </View>
    </Screen>
  );
}
