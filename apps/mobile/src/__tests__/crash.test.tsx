import { render, screen, fireEvent } from '@testing-library/react-native';
import { Text } from 'react-native';
import { Boundary, CrashScreen } from '@/shell/CrashScreen';

const Broken = (): never => {
  throw new Error('no se puede pintar');
};

test('una pantalla que falla lo dice y deja reintentar, sin proveedores alrededor', async () => {
  const retry = jest.fn();
  await render(<CrashScreen retry={retry} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));
  expect(retry).toHaveBeenCalled();
});

test('una tarjeta que falla no se lleva por delante a las demás', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  let broken = true;
  const Card = () => (broken ? <Broken /> : <Text>la tarjeta</Text>);
  const home = (loaded: number) => (
    <>
      <Boundary resetKey={loaded}>
        <Card />
      </Boundary>
      <Text>lo demás</Text>
    </>
  );
  await render(home(1));
  expect(screen.getByText('lo demás')).toBeTruthy();
  expect(screen.queryByText('la tarjeta')).toBeNull();
  // Al recargar Inicio se vuelve a intentar.
  broken = false;
  await screen.rerender(home(2));
  expect(screen.getByText('la tarjeta')).toBeTruthy();
  jest.restoreAllMocks();
});
