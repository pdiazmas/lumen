import { Button, Text, space } from '@lumen/ui';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { askPermission } from './permission';

const HEIGHT = 220;

/** Lector de códigos QR con la cámara; si falta el permiso, lo pide. */
export function QrScanner({ onScanned }: { onScanned: (data: string) => void }) {
  const { t } = useTranslation();
  const [permission, request] = useCameraPermissions();
  if (!permission?.granted)
    return (
      <View style={{ gap: space[3] }}>
        <Text tone="inkMuted">{t('messages.cameraPermission')}</Text>
        <Button
          label={t('messages.allowCamera')}
          variant="secondary"
          onPress={() => void askPermission(request, permission)}
        />
      </View>
    );
  return (
    <CameraView
      style={{ height: HEIGHT, borderRadius: 12 }}
      barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
      onBarcodeScanned={({ data }) => onScanned(data)}
    />
  );
}
