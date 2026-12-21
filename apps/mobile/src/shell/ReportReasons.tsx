import { ReportReasonSchema, type ReportReason } from '@lumen/contracts';
import { ListItem, Text } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

/** Motivos de denuncia, iguales en el chat y en Social. */
export function ReportReasons({
  value,
  onChange,
}: {
  value: ReportReason | null;
  onChange: (reason: ReportReason) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <Text variant="label">{t('messages.reportReason')}</Text>
      <View>
        {ReportReasonSchema.options.map((r, i, all) => (
          <ListItem
            key={r}
            title={t(`messages.reasons.${r}`)}
            selected={value === r}
            last={i === all.length - 1}
            onPress={() => onChange(r)}
          />
        ))}
      </View>
    </>
  );
}
