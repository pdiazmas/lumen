import { render, screen, fireEvent } from '@testing-library/react-native';
import { Text } from 'react-native';
import { CrashScreen, Optional } from '@/shell/CrashScreen';

const Broken = (): never => {
  throw new Error('no se puede pintar');
};

test('una pantalla que falla lo dice y deja reintentar, sin proveedores alrededor', async () => {
  const retry = jest.fn();
  await render(<CrashScreen error={new Error('x')} retry={retry} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));
  expect(retry).toHaveBeenCalled();
});

test('una tarjeta que falla no se lleva por delante a las demás', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  await render(
    <>
      <Optional>
        <Broken />
      </Optional>
      <Text>lo demás</Text>
    </>,
  );
  expect(screen.getByText('lo demás')).toBeTruthy();
  jest.restoreAllMocks();
});
