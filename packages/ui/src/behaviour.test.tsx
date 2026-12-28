import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useState, type ReactElement, type ReactNode } from 'react';
import { AccessibilityInfo } from 'react-native';
import {
  Avatar,
  Button,
  Card,
  KeyValue,
  ListItem,
  Sheet,
  SheetCoverContext,
  SheetGroup,
  Switch,
  TabBar,
  Text,
  TextField,
  ThemeProvider,
  Toast,
} from './index';

const wrap = (ui: ReactElement) => render(<ThemeProvider>{ui}</ThemeProvider>);
type Node = { props: Record<string, unknown> };
const having = (prop: string) =>
  screen.root!.queryAll((n: Node) => typeof n.props[prop] === 'function', {} as never)[0]!;

describe('la hoja', () => {
  const onClose = jest.fn();
  const sheet = (busy = false) => (
    <Sheet visible title="Confirmar pago" busy={busy} onClose={onClose}>
      <Text>24,90 €</Text>
    </Sheet>
  );
  /** El dedo en la cabecera: baja `dy` puntos y se suelta. */
  const drag = async (dy: number) => {
    const head = having('onResponderMove');
    const at = (pageY: number, timeStamp: number) => {
      const touch = { pageX: 0, pageY, identifier: 1, timestamp: timeStamp, touchActive: true };
      const bank = {
        startPageX: 0,
        startPageY: 0,
        startTimeStamp: 1,
        currentPageX: 0,
        currentPageY: pageY,
        currentTimeStamp: timeStamp,
        previousPageX: 0,
        previousPageY: 0,
        previousTimeStamp: 1,
        touchActive: true,
      };
      return {
        nativeEvent: { ...touch, touches: [touch], changedTouches: [touch] },
        touchHistory: {
          touchBank: [bank],
          numberActiveTouches: 1,
          indexOfSingleActiveTouch: 0,
          mostRecentTimeStamp: timeStamp,
        },
      };
    };
    const { props } = head as { props: Record<string, (event: unknown) => void> };
    await act(async () => {
      props.onResponderGrant!(at(0, 1));
      props.onResponderMove!(at(dy, 1_000));
      props.onResponderRelease!(at(dy, 1_000));
    });
  };
  const outside = () =>
    act(async () => {
      const scrim = screen.root!.queryAll(
        (n: Node) => typeof n.props.onResponderRelease === 'function' && !n.props.onResponderMove,
        {} as never,
      )[0] as unknown as { props: { onResponderRelease: () => void } } | undefined;
      scrim?.props.onResponderRelease();
    });
  beforeEach(() => jest.clearAllMocks());

  test('se cierra tocando fuera o arrastrándola hacia abajo; un tirón corto no la cierra', async () => {
    await wrap(sheet());
    await outside();
    expect(onClose).toHaveBeenCalledTimes(1);
    await drag(40);
    expect(onClose).toHaveBeenCalledTimes(1);
    await drag(200);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  test('con el pago en marcha no se cierra de ninguna forma', async () => {
    await wrap(sheet(true));
    await fireEvent.press(screen.getByRole('button', { name: 'Cerrar' }));
    await outside();
    await drag(200);
    expect(onClose).not.toHaveBeenCalled();
  });

  test('se aparta mientras suena una llamada y vuelve después', async () => {
    const at = (call: boolean) => (
      <ThemeProvider>
        <SheetCoverContext.Provider value={call}>{sheet()}</SheetCoverContext.Provider>
      </ThemeProvider>
    );
    await render(at(true));
    expect(screen.queryByText('24,90 €')).toBeNull();
    await screen.rerender(at(false));
    expect(screen.getByText('24,90 €')).toBeTruthy();
  });

  describe('en un grupo', () => {
    // iOS no abre una ventana mientras otra se abre o se cierra: «Opinar» no enseñaba nada.
    const Loading = () => <Sheet visible title="Cargando" onClose={onClose} children={null} />;
    const Note = () => {
      const [text, setText] = useState('');
      return (
        <Sheet visible title="Opinar" onClose={onClose}>
          <TextField label="Comentario" value={text} onChangeText={setText} />
        </Sheet>
      );
    };
    const at = (child: ReactNode, call = false) => (
      <ThemeProvider>
        <SheetCoverContext.Provider value={call}>
          <SheetGroup>{child}</SheetGroup>
        </SheetCoverContext.Provider>
      </ThemeProvider>
    );

    test('la que entra ocupa la misma ventana, y sin ninguna no queda ventana', async () => {
      const modal = () =>
        screen.root!.queryAll((n: Node) => n.props.accessibilityViewIsModal === true, {
          includeSelf: true,
        } as never)[0];
      await render(at(<Loading />));
      expect(screen.getByText('Cargando')).toBeTruthy();
      const first = modal();
      expect(first).toBeDefined();
      await screen.rerender(at(<Note />));
      expect(screen.queryByText('Cargando')).toBeNull();
      expect(screen.getByText('Opinar')).toBeTruthy();
      expect(modal() === first).toBe(true);
      await screen.rerender(at(null));
      expect(screen.toJSON()).toBeNull();
    });

    test('la que vuelve no hereda lo que se arrastró la otra para cerrarla', async () => {
      const Steps = () => {
        const [asking, setAsking] = useState(true);
        return asking ? (
          <Sheet visible title="Confirmar" onClose={() => setAsking(false)} children={null} />
        ) : (
          <Note />
        );
      };
      await render(at(<Steps />));
      await drag(200);
      expect(screen.getByText('Opinar')).toBeTruthy();
      expect(JSON.stringify(screen.toJSON())).not.toContain('"translateY":200');
      expect(JSON.stringify(screen.toJSON())).toContain('"translateY":0');
    });

    test('una llamada que la aparta no borra lo escrito', async () => {
      await render(at(<Note />));
      await fireEvent.changeText(screen.getByLabelText('Comentario'), 'Muy bueno');
      await screen.rerender(at(<Note />, true));
      expect(screen.queryByText('Opinar')).toBeNull();
      await screen.rerender(at(<Note />));
      expect(screen.getByDisplayValue('Muy bueno')).toBeTruthy();
    });
  });
});

test('TabBar: el aro del centro solo sale si lo abierto vive en él', async () => {
  const bar = (active: boolean) => (
    <ThemeProvider>
      <TabBar
        active="ajustes"
        label="Pilares"
        onSelect={() => {}}
        items={[{ key: 'inicio', label: 'Inicio', icon: 'inicio' }]}
        center={{ label: 'Más', active, onPress: () => {} }}
      />
    </ThemeProvider>
  );
  await render(bar(true));
  expect(screen.getByTestId('tab-center-ring')).toBeTruthy();
  await screen.rerender(bar(false));
  expect(screen.queryByTestId('tab-center-ring')).toBeNull();
});

test('ListItem dice el importe y cuál es la opción elegida', async () => {
  await wrap(
    <>
      <ListItem title="Nori Sushi" subtitle="Ayer" amount="−24,90 €" onPress={() => {}} />
      <ListItem title="Català" selected onPress={() => {}} />
      <ListItem title="English" selected={false} onPress={() => {}} />
    </>,
  );
  expect(screen.getByRole('button', { name: 'Nori Sushi. Ayer. −24,90 €' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Català', selected: true })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'English', selected: false })).toBeTruthy();
});

test('Toast: VoiceOver lo dice, que en iOS no hay regiones vivas', async () => {
  const say = jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions').mockClear();
  await wrap(<Toast message="Publicación archivada" />);
  expect(say).toHaveBeenCalledWith('Publicación archivada', { queue: true });
});

test('un botón cargando y un interruptor apagado no responden al toque', async () => {
  const onPress = jest.fn();
  await wrap(
    <>
      <Button label="Pagar" loading onPress={onPress} />
      <Switch label="Avisos" value={false} disabled onChange={onPress} />
    </>,
  );
  await fireEvent.press(screen.getByRole('button', { name: 'Pagar' }));
  await fireEvent.press(screen.getByRole('switch', { name: 'Avisos' }));
  expect(onPress).not.toHaveBeenCalled();
});

test('la fila de una cuenta verificada lo dice, no solo lo enseña', async () => {
  await wrap(
    <ListItem
      title="Clara"
      subtitle="@clara"
      leading={<Avatar name="Clara" verified />}
      onPress={jest.fn()}
    />,
  );
  expect(screen.getByRole('button', { name: 'Clara, verificado. @clara' })).toBeTruthy();
});

test('Card dice su descripción y deja sus botones fuera de lo que se toca', async () => {
  const open = jest.fn();
  await wrap(
    <Card
      title="Tu pedido"
      description="En camino"
      onPress={open}
      footer={<Button label="Cancelar" />}
    />,
  );
  const card = screen.getByRole('button', { name: 'Tu pedido. En camino' });
  expect(card.queryAll((n: Node) => n.props.accessibilityLabel === 'Cancelar')).toEqual([]);
  expect(screen.getByRole('button', { name: 'Cancelar' })).toBeTruthy();
});

test('KeyValue se lee de una vez', async () => {
  await wrap(<KeyValue label="Total" value="12 €" />);
  expect(screen.getByLabelText('Total: 12 €')).toBeTruthy();
});
