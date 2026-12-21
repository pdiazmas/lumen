import { ReportReasonSchema, type ReportReason } from '@lumen/contracts';
import { ListItem, Text } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

/** Motivos de denuncia: los del chat y de Social, salvo que un pilar pase los suyos (Citas). */
export function ReportReasons<R extends string = ReportReason>({
  value,
  onChange,
  reasons = ReportReasonSchema.options as readonly string[] as readonly R[],
  label,
  title,
}: {
  value: R | null;
  onChange: (reason: R) => void;
  reasons?: readonly R[];
  label?: (reason: R) => string;
  title?: string;
}) {
  const { t } = useTranslation();
  const reasonLabel = label ?? ((r: R) => t(`messages.reasons.${r as ReportReason}`));
  return (
    <>
      <Text variant="label">{title ?? t('messages.reportReason')}</Text>
      <View>
        {reasons.map((r, i, all) => (
          <ListItem
            key={r}
            title={reasonLabel(r)}
            selected={value === r}
            last={i === all.length - 1}
            onPress={() => onChange(r)}
          />
        ))}
      </View>
    </>
  );
}
