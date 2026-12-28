/** El cuerpo de cualquier pantalla: bajar hasta el final, recargar y cambiar lo que enseña. */
import { Button, ThemeProvider } from '@lumen/ui';
import { useState } from 'react';
import { Animated, ScrollView } from 'react-native';
import { chromeScrollTracker } from '@/shell/chrome';
import { Screen, useOnScreenEnd } from '@/shell/Screen';
import '@/shell/i18n';
import { act, fireEvent, renderRouter, screen } from '@/testing/render';
import { mockServer, routes, signedIn } from '@/testing/router';

type Node = { props: Record<string, unknown> };
const body = () => screen.root!.queryAll((n: Node) => !!n.props.onScrollEndDrag, {} as never)[0]!;
const at = (y: number) => ({
  nativeEvent: {
    contentOffset: { x: 0, y },
    layoutMeasurement: { width: 390, height: 600 },
    contentSize: { width: 390, height: 2_000 },
  },
});
const spyScroll = () =>
  jest.spyOn(ScrollView.prototype as never, 'scrollTo' as never).mockClear() as jest.SpyInstance;
const show = (Page: () => React.JSX.Element) =>
  renderRouter(
    {
      index: () => (
        <ThemeProvider>
          <Page />
        </ThemeProvider>
      ),
    },
    { initialUrl: '/' },
  );

afterEach(() => jest.restoreAllMocks());

test('cada bajada hasta el final pide más una sola vez', async () => {
  const more = jest.fn();
  const List = () => {
    useOnScreenEnd(more);
    return null;
  };
  await show(() => (
    <Screen>
      <List />
    </Screen>
  ));
  await fireEvent.scroll(body(), at(1_380));
  await fireEvent.scroll(body(), at(1_400));
  expect(more).toHaveBeenCalledTimes(1);
  // Hay que subir para que la siguiente bajada vuelva a contar…
  await fireEvent.scroll(body(), at(900));
  await fireEvent.scroll(body(), at(1_400));
  expect(more).toHaveBeenCalledTimes(2);
  // …o, ya abajo del todo, seguir tirando.
  await fireEvent(body(), 'scrollEndDrag', at(1_460));
  expect(more).toHaveBeenCalledTimes(3);
});

test('al tirar para recargar, la rueda se para también si falla', async () => {
  let fail: () => void = () => undefined;
  const load = () => new Promise((_, reject) => (fail = () => reject(new Error('sin red'))));
  await show(() => <Screen onRefresh={load}>{null}</Screen>);
  const wheel = () =>
    (body().props.refreshControl as { props: { refreshing: boolean; onRefresh: () => void } })
      .props;
  await act(async () => wheel().onRefresh());
  expect(wheel().refreshing).toBe(true);
  await act(async () => fail());
  expect(wheel().refreshing).toBe(false);
});

test('otro contenido en la misma pantalla empieza arriba, y lo que no existe no deja su pie', async () => {
  let change: () => void = () => undefined;
  const { useState } = require('react');
  await show(() => {
    const [id, setId] = useState('uno');
    change = () => setId('dos');
    return (
      <Screen resetKey={id} missing={id === 'dos'} footer={<Button label="Comprar" />}>
        {null}
      </Screen>
    );
  });
  expect(screen.getByRole('button', { name: 'Comprar' })).toBeTruthy();
  const scrollTo = spyScroll();
  await act(async () => change());
  expect(scrollTo).toHaveBeenCalledWith({ y: 0, animated: false });
  expect(screen.getByText('No hemos encontrado esta página.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Comprar' })).toBeNull();
});

test('otro contenido empieza arriba aunque la pantalla se acorte antes de moverse (USO-02)', async () => {
  let change: () => void = () => undefined;
  const { useState } = require('react');
  await show(() => {
    const [id, setId] = useState('uno');
    change = () => setId('dos');
    return <Screen resetKey={id}>{null}</Screen>;
  });
  const height = (h: number) => ({
    nativeEvent: { layout: { x: 0, y: 0, width: 390, height: h } },
  });
  await fireEvent(body(), 'layout', height(600));
  await fireEvent.scroll(body(), at(1_400));
  const toEnd = jest.spyOn(
    ScrollView.prototype as never,
    'scrollToEnd' as never,
  ) as jest.SpyInstance;
  await fireEvent(body(), 'layout', height(560));
  expect(toEnd).toHaveBeenCalledTimes(1);
  await act(async () => change());
  await fireEvent(body(), 'layout', height(500));
  expect(toEnd).toHaveBeenCalledTimes(1);
});

test('tocar en el menú la pantalla abierta la lleva arriba (TRV-01)', async () => {
  signedIn();
  mockServer({});
  await renderRouter(routes(), { initialUrl: '/ajustes' });
  await fireEvent.press(screen.getByTestId('tab-center'));
  const scrollTo = spyScroll();
  await fireEvent.press(screen.getByRole('button', { name: 'Ajustes' }));
  expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ y: 0 }));
});

test('una pantalla que ocupa el sitio de otra empieza con los menús a la vista', async () => {
  let next = () => undefined as void;
  await show(function Two() {
    const [second, setSecond] = useState(false);
    next = () => setSecond(true);
    return second ? (
      <Screen key="b">
        <Button label="Seguir" />
      </Screen>
    ) : (
      <Screen key="a">{null}</Screen>
    );
  });
  jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000);
  const moves = jest.spyOn(Animated, 'timing');
  const track = chromeScrollTracker();
  [0, 100, 200, 300].forEach((y) => track(y, 600, 3_000));
  expect(moves).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.objectContaining({ toValue: 0 }),
  );
  await act(async () => next());
  expect(moves).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.objectContaining({ toValue: 1 }),
  );
});
