import { fireEvent, render, screen } from '@testing-library/react-native';
import { useState, type ReactElement } from 'react';
import { StyleSheet, type ViewStyle } from 'react-native';
import {
  Avatar,
  Badge,
  BalanceCard,
  Button,
  Card,
  ChatBubble,
  Chip,
  ConsentSheet,
  E2eNotice,
  EmptyState,
  Icon,
  iconNames,
  ListItem,
  Logo,
  ModeSwitcher,
  OtpField,
  PaymentSheet,
  SecurityAlert,
  Sheet,
  Switch,
  Checkbox,
  TabBar,
  TextField,
  ThemeProvider,
  Toast,
  colors,
  IconButton,
} from './index';
import { splitLinks } from './components/ChatBubble';

const wrap = (ui: ReactElement, preference: 'dark' | 'light' = 'dark') =>
  render(<ThemeProvider preference={preference}>{ui}</ThemeProvider>);
const flat = (el: { props: { style?: unknown } }) =>
  StyleSheet.flatten(el.props.style as never) as Record<string, unknown>;

describe('Componentes del sistema de diseño (19) y accesibilidad (NFR-13)', () => {
  test('Button: rol, nombre accesible, pastilla, control de 52 px y ámbar solo en primary', async () => {
    const onPress = jest.fn();
    await wrap(<Button label="Continuar" onPress={onPress} />);
    const b = screen.getByRole('button', { name: 'Continuar' });
    await fireEvent.press(b);
    expect(onPress).toHaveBeenCalled();
    const s = flat(b);
    expect(s.minHeight).toBe(52);
    expect(s.borderRadius).toBe(999);
    expect(s.backgroundColor).toBe(colors.dark.brand);
  });

  test('Button: variantes secundarias sin ámbar y desactivado anunciado', async () => {
    await wrap(
      <>
        <Button label="Uno" variant="solid" onPress={() => {}} />
        <Button label="Dos" variant="secondary" disabled />
      </>,
    );
    expect(flat(screen.getByRole('button', { name: 'Uno' })).backgroundColor).toBe(colors.dark.ink);
    const d = screen.getByRole('button', { name: 'Dos' });
    expect(d.props.accessibilityState.disabled).toBe(true);
  });

  test('un control relleno dentro de una tarjeta se distingue de ella', async () => {
    await wrap(
      <Card>
        <IconButton icon="cerrar" label="Quitar" filled onPress={() => {}} />
      </Card>,
    );
    const { backgroundColor } = flat(screen.getByRole('button', { name: 'Quitar' }));
    expect(backgroundColor).toBe(colors.dark.surface2);
  });

  test('Button pequeño mantiene 44 px de zona táctil', async () => {
    await wrap(<Button label="Avísame" small variant="solid" />);
    const b = screen.getByRole('button', { name: 'Avísame' });
    expect((flat(b).minHeight as number) + 2 * (b.props.hitSlop as number)).toBeGreaterThanOrEqual(
      44,
    );
  });

  test('TextField: etiqueta y error anunciados', async () => {
    await wrap(
      <TextField label="Correo" error="Revisa el correo" value="" onChangeText={() => {}} />,
    );
    expect(screen.getByLabelText('Correo')).toBeTruthy();
    expect(screen.getByText('Revisa el correo')).toBeTruthy();
  });

  test('Badge, Avatar e insignia de verificado', async () => {
    await wrap(
      <>
        <Badge label="Verificado" tone="verified" />
        <Avatar name="Marta Soler" verified />
      </>,
    );
    expect(screen.getByLabelText('Verificado')).toBeTruthy();
    expect(screen.getByLabelText('Marta Soler, verificado')).toBeTruthy();
    expect(screen.getByText('MS')).toBeTruthy();
  });

  test('Card y ListItem pulsables con nombre accesible', async () => {
    const onPress = jest.fn();
    await wrap(
      <>
        <Card title="La Huerta de Lleida" description="Abierto" media />
        <ListItem
          title="Pedido en camino"
          subtitle="Nori Sushi"
          icon="comida"
          chevron
          onPress={onPress}
        />
      </>,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Pedido en camino. Nori Sushi' }));
    expect(onPress).toHaveBeenCalled();
    expect(screen.getByText('La Huerta de Lleida')).toBeTruthy();
  });

  test('TabBar: pestañas con estado seleccionado y zona táctil mínima', async () => {
    const onSelect = jest.fn();
    await wrap(
      <TabBar
        active="inicio"
        onSelect={onSelect}
        label="Pilares"
        items={[
          { key: 'inicio', label: 'Inicio', icon: 'inicio' },
          { key: 'social', label: 'Social', icon: 'social' },
        ]}
      />,
    );
    const tab = screen.getByRole('tab', { name: 'Social' });
    expect(screen.getByRole('tab', { name: 'Inicio' }).props.accessibilityState.selected).toBe(
      true,
    );
    expect(flat(tab).minWidth).toBeGreaterThanOrEqual(44);
    // iOS no dice que es una pestaña si no se le da escrito.
    expect(tab.props.accessibilityValue).toMatchObject({ text: 'pestaña 2 de 2' });
    await fireEvent.press(tab);
    expect(onSelect).toHaveBeenCalledWith('social');
  });

  test('TabBar: el botón del centro ocupa un hueco igual que las pestañas', async () => {
    await wrap(
      <TabBar
        active="inicio"
        onSelect={jest.fn()}
        label="Pilares"
        center={{ label: 'Más', onPress: jest.fn() }}
        items={[
          { key: 'inicio', label: 'Inicio', icon: 'inicio' },
          { key: 'social', label: 'Social', icon: 'social' },
        ]}
      />,
    );
    // Con un ancho mínimo distinto, el móvil no reparte por igual y el resalte se descentra.
    const slot = ({ flex, minWidth }: ViewStyle) => ({ flex, minWidth });
    expect(slot(flat(screen.getByRole('button', { name: 'Más' })))).toEqual(
      slot(flat(screen.getByRole('tab', { name: 'Social' }))),
    );
  });

  test('Checkbox anuncia su estado y cambia al tocar', async () => {
    const onChange = jest.fn();
    await wrap(
      <Checkbox label="Confirmo que tengo 18 años o más." value={false} onChange={onChange} />,
    );
    const box = screen.getByRole('button', { name: 'Confirmo que tengo 18 años o más.' });
    expect(box.props.accessibilityValue.text).toBe('sin marcar');
    expect(flat(box).minHeight).toBeGreaterThanOrEqual(44);
    await fireEvent.press(box);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  test('ListItem con un botón a la derecha deja llegar a la fila y al botón', async () => {
    const open = jest.fn();
    const close = jest.fn();
    await wrap(
      <ListItem
        title="Camarera"
        subtitle="3 candidaturas"
        onPress={open}
        trailingControl
        trailing={<Button label="Cerrar" small onPress={close} />}
      />,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Camarera. 3 candidaturas' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Cerrar' }));
    expect(open).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
  });

  test('con un solo modo no hay nada que elegir ni nota que leer', async () => {
    await wrap(
      <ModeSwitcher
        active="social"
        onChange={() => undefined}
        modes={[{ key: 'social', label: 'Social' }]}
        note="Cada modo tiene su perfil"
      />,
    );
    expect(screen.queryByText('Social')).toBeNull();
    expect(screen.queryByText('Cada modo tiene su perfil')).toBeNull();
  });

  test('ModeSwitcher y Chip anuncian la selección', async () => {
    const onChange = jest.fn();
    await wrap(
      <>
        <ModeSwitcher
          active="social"
          onChange={onChange}
          modes={[
            { key: 'social', label: 'Social' },
            { key: 'citas', label: 'Citas' },
          ]}
          note="Cada modo tiene su perfil"
        />
        <Chip label="Cerca" selected onPress={() => undefined} />
        <Chip label="Lleida" />
      </>,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Citas' }));
    expect(onChange).toHaveBeenCalledWith('citas');
    expect(screen.getByRole('button', { name: 'Cerca' }).props.accessibilityState.selected).toBe(
      true,
    );
    // Sin nada que pulsar es un dato: el lector no lo anuncia como botón.
    expect(screen.queryByRole('button', { name: 'Lleida' })).toBeNull();
    expect(screen.getByLabelText('Lleida')).toBeOnTheScreen();
  });

  test('ChatBubble y aviso de cifrado', async () => {
    const onLongPress = jest.fn();
    await wrap(
      <>
        <E2eNotice />
        <ChatBubble speaker="Tú" text="¿Cenamos el viernes?" time="20:14" mine />
        <ChatBubble speaker="Mensaje" amount="12,50 €" text="Pizza" time="20:15" />
        <ChatBubble
          speaker="Mensaje"
          actionsLabel="Acciones"
          text="Hola"
          time="20:16"
          label="Reenviado"
          onLongPress={onLongPress}
        />
      </>,
    );
    await fireEvent(screen.getByLabelText('Mensaje: Reenviado. Hola, 20:16'), 'longPress');
    expect(onLongPress).toHaveBeenCalled();
    expect(screen.getByLabelText('Cifrado de extremo a extremo')).toBeTruthy();
    expect(screen.getByLabelText('Tú: ¿Cenamos el viernes?, 20:14')).toBeTruthy();
    expect(screen.getByText('12,50 €')).toBeTruthy();
  });

  test('una dirección se corta donde acaba, con sus paréntesis (R8B-05)', () => {
    const wiki = 'https://es.wikipedia.org/wiki/Mercurio_(planeta)';
    expect(splitLinks(`Mira ${wiki}, vale`)).toEqual(['Mira ', wiki, ', vale']);
    expect(splitLinks(`(${wiki})`)).toEqual(['(', wiki, ')']);
    expect(splitLinks('(https://lumen.app)')).toEqual(['(', 'https://lumen.app', ')']);
    expect(splitLinks('https://lumen.app، نعم')).toEqual(['', 'https://lumen.app', '، نعم']);
    const own = 'lumen://comida/grupo/0190-a';
    expect(splitLinks(`Pide aquí: ${own}.`)).toEqual(['Pide aquí: ', own, '.']);
  });

  test('BalanceCard oculta el saldo', async () => {
    function Card() {
      const [hidden, setHidden] = useState(false);
      return (
        <BalanceCard
          label="Cartera"
          amount="248,60 €"
          delta="+32,00 € esta semana"
          hideLabel="Ocultar"
          showLabel="Mostrar"
          hiddenLabel="Saldo oculto"
          hidden={hidden}
          onHiddenChange={setHidden}
        />
      );
    }
    await wrap(<Card />);
    expect(screen.getByText('248,60 €')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Ocultar' }));
    expect(screen.queryByText('248,60 €')).toBeNull();
    expect(screen.getByLabelText('Saldo oculto')).toBeTruthy();
  });

  test('PaymentSheet muestra quién, qué y cuánto antes de confirmar', async () => {
    const onConfirm = jest.fn();
    await wrap(
      <PaymentSheet
        visible
        title="Confirmar pago"
        amount="24,90 €"
        details={[
          { label: 'Para', value: 'Nori Sushi' },
          { label: 'Concepto', value: 'Pedido' },
        ]}
        confirmLabel="Pagar"
        cancelLabel="Cancelar"
        onConfirm={onConfirm}
        onClose={() => {}}
      />,
    );
    expect(screen.getByText('24,90 €')).toBeTruthy();
    expect(screen.getByText('Nori Sushi')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Pagar' }));
    expect(onConfirm).toHaveBeenCalled();
  });

  test('ConsentSheet: rechazar es tan accesible como aceptar', async () => {
    const onDecline = jest.fn();
    await wrap(
      <ConsentSheet
        visible
        title="Compartir datos"
        text="Tu perfil de Citas no se comparte"
        acceptLabel="Aceptar"
        declineLabel="Ahora no"
        onAccept={() => {}}
        onDecline={onDecline}
      />,
    );
    const a = flat(screen.getByRole('button', { name: 'Aceptar' }));
    const d = flat(screen.getByRole('button', { name: 'Ahora no' }));
    expect(a.minHeight).toBe(d.minHeight);
    await fireEvent.press(screen.getByRole('button', { name: 'Ahora no' }));
    expect(onDecline).toHaveBeenCalled();
  });

  test('un aviso con botones se lee de una vez, y los botones aparte', async () => {
    await wrap(
      <SecurityAlert title="¿Todo bien?" text="Tu cita sigue." actions={<Button label="Sí" />} />,
    );
    expect(screen.getByLabelText('¿Todo bien? Tu cita sigue.')).toHaveProp('accessible', true);
    expect(screen.getByRole('button', { name: 'Sí' })).toBeTruthy();
  });

  test('SecurityAlert de peligro se anuncia como alerta', async () => {
    await wrap(
      <SecurityAlert tone="danger" title="Inicio de sesión nuevo" text="iPhone en Lleida" />,
    );
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  test('Switch: rol switch y estado', async () => {
    const onChange = jest.fn();
    await wrap(<Switch label="Notificaciones" value={false} onChange={onChange} />);
    const sw = screen.getByRole('switch', { name: 'Notificaciones' });
    expect(sw.props.accessibilityState.checked).toBe(false);
    await fireEvent.press(sw);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  test('Toast con acción', async () => {
    const onAction = jest.fn();
    await wrap(
      <Toast message="Publicación archivada" actionLabel="Deshacer" onAction={onAction} />,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Deshacer' }));
    expect(onAction).toHaveBeenCalled();
  });

  test('OtpField enseña su error y lo une al campo', async () => {
    await wrap(
      <OtpField label="Código" value="" onChange={jest.fn()} error="Ese código no vale" />,
    );
    expect(screen.getByText('Ese código no vale')).toBeTruthy();
    expect(screen.getByLabelText('Código').props['aria-invalid']).toBe(true);
    expect(screen.getByLabelText('Código').props.accessibilityHint).toBe('Ese código no vale');
  });

  test('la hoja se cierra con su botón (USO8-01)', async () => {
    const onClose = jest.fn();
    await wrap(
      <Sheet visible title="Confirmar" onClose={onClose}>
        {null}
      </Sheet>,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Cerrar' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('OtpField acepta pegar el código entero y descarta lo que no son cifras', async () => {
    const onChange = jest.fn();
    await wrap(<OtpField label="Código" value="" onChange={onChange} />);
    await fireEvent.changeText(screen.getByLabelText('Código'), ' 123-456 7');
    expect(onChange).toHaveBeenCalledWith('123456');
  });

  test('EmptyState, Logo e iconos', async () => {
    await wrap(
      <>
        <EmptyState icon="social" title="Aún no hay nada" text="Sigue a alguien" />
        <Logo />
        <Icon name="candado" label="Cifrado" />
      </>,
    );
    expect(screen.getByText('Aún no hay nada')).toBeTruthy();
    expect(screen.getByLabelText('lumen')).toBeTruthy();
    expect(screen.getByLabelText('Cifrado')).toBeTruthy();
    expect(iconNames).toHaveLength(64);
  });

  test('El tema claro cambia los colores sin cambiar la jerarquía', async () => {
    await wrap(<Button label="Entrar" variant="solid" onPress={() => {}} />, 'light');
    expect(flat(screen.getByRole('button', { name: 'Entrar' })).backgroundColor).toBe(
      colors.light.ink,
    );
  });
});

describe('IconButton', () => {
  test('44 px y nombre accesible', async () => {
    await wrap(<IconButton icon="buscar" label="Buscar" />);
    const b = screen.getByRole('button', { name: 'Buscar' });
    expect(flat(b).width).toBe(44);
  });
  test('como interruptor anuncia si está activo', async () => {
    await wrap(<IconButton icon="me-gusta" label="Me gusta" active />);
    expect(screen.getByRole('button', { name: 'Me gusta', selected: true })).toBeTruthy();
  });
});
