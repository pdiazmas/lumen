import { View } from 'react-native';
import { space } from '../tokens';
import { Button } from './Button';
import { KeyValue, Sheet } from './Sheet';
import { Text } from './Text';

export interface ConsentSheetProps {
  visible: boolean;
  title: string;
  text: string;
  /** Qué datos se comparten y con quién (NUC-23, NFR-09). */
  details?: { label: string; value: string }[];
  acceptLabel: string;
  declineLabel: string;
  onAccept: () => void;
  onDecline: () => void;
}

/** Consentimiento explícito: rechazar es tan fácil como aceptar (mismo tamaño de botón). */
export function ConsentSheet({
  visible,
  title,
  text,
  details = [],
  acceptLabel,
  declineLabel,
  onAccept,
  onDecline,
}: ConsentSheetProps) {
  return (
    <Sheet visible={visible} title={title} onClose={onDecline}>
      <Text tone="inkMuted">{text}</Text>
      {details.length ? (
        <View>
          {details.map((d, i) => (
            <KeyValue
              key={d.label}
              label={d.label}
              value={d.value}
              last={i === details.length - 1}
            />
          ))}
        </View>
      ) : null}
      <View style={{ gap: space[2] }}>
        <Button label={acceptLabel} variant="solid" block onPress={onAccept} />
        <Button label={declineLabel} variant="secondary" block onPress={onDecline} />
      </View>
    </Sheet>
  );
}
