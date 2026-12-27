/** Piezas pequeñas del armazón: unir nombres, permisos, el día de hoy y los recordatorios. */
import { createI18n } from '@lumen/i18n';
import * as Notifications from 'expo-notifications';
import { AccessibilityInfo, Animated, AppState, Linking, Platform } from 'react-native';
import { chromeScrollTracker, showChrome } from '@/shell/chrome';
import { scheduleComeBack } from '@/shell/comeBack';
import { joinList } from '@/shell/joinList';
import { endTime, maskDay, maskTime } from '@/shell/masks';
import { askPermission } from '@/shell/permission';
import { useToday } from '@/shell/useToday';
import { usePreferences } from '@/state/preferences';
import { followSystemAccessibility, useSystemAccessibility } from '@/state/systemAccessibility';
import { act, renderHook } from '@/testing/render';

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

test.each([
  [['Marta'], 'Marta'],
  [['Laia', 'Carla', 'Marta'], 'Laia, Carla y Marta'],
  [['Marta', 'Irene'], 'Marta e Irene'],
  [['Marta', 'Hilari'], 'Marta e Hilari'],
  [['cal', 'hielo'], 'cal y hielo'],
])('«%s» se unen como «%s»', (names, joined) => {
  expect(joinList(names, createI18n('es').t)).toBe(joined);
});

test.each([
  [maskTime, '1230', '12:30'],
  [maskTime, '930', '09:30'],
  [maskTime, '8:', '08'],
  [maskTime, '8:30', '08:30'],
  [maskTime, '2', '2'],
  [endTime, '09', '09:00'],
  [endTime, '24:00', '00:00'],
  [endTime, '21:30', '21:30'],
  [maskDay, '09012027', '09/01/2027'],
  [maskDay, '3/1/2027', '03/01/2027'],
  [maskDay, '412', '04/12'],
  [maskDay, '155', '15/05'],
])('una cifra sola lleva su cero delante (%#)', (mask, typed, shown) => {
  expect(mask(typed)).toBe(shown);
  // Volver a pasar lo ya escrito, como hace el campo con cada tecla, no lo cambia.
  expect(mask(shown)).toBe(shown);
});

describe('pedir un permiso del teléfono', () => {
  const settings = () => jest.spyOn(Linking, 'openSettings').mockClear().mockResolvedValue();
  const answer = (granted: boolean, canAskAgain: boolean) =>
    jest.fn(async () => ({ granted, canAskAgain }));

  test('negado para siempre, abre los ajustes en vez de no hacer nada', async () => {
    const open = settings();
    const request = answer(false, false);
    expect(await askPermission(request, { granted: false, canAskAgain: false })).toBe(false);
    expect(open).toHaveBeenCalledTimes(1);
    expect(request).not.toHaveBeenCalled();
    // Sin saber cómo estaba, se descubre al pedirlo.
    expect(await askPermission(request)).toBe(false);
    expect(open).toHaveBeenCalledTimes(2);
  });

  test('decir «no» una vez, o que sí, no lleva a los ajustes', async () => {
    const open = settings();
    expect(await askPermission(answer(false, true))).toBe(false);
    expect(await askPermission(answer(true, true))).toBe(true);
    expect(open).not.toHaveBeenCalled();
  });
});

describe('el día de hoy', () => {
  const day = (hook: { result: { current: Date } }) => hook.result.current.getDate();

  test('cambia a medianoche con la app abierta', async () => {
    jest.useFakeTimers({ now: new Date(2026, 11, 23, 23, 59, 0) });
    const hook = await renderHook(() => useToday());
    expect(day(hook)).toBe(23);
    await act(async () => void jest.advanceTimersByTime(62_000));
    expect(day(hook)).toBe(24);
    await hook.unmount();
  });

  test('y al volver a la app al día siguiente, aunque el reloj interno se parase', async () => {
    jest.useFakeTimers({ now: new Date(2026, 11, 23, 12) });
    const listen = jest.spyOn(AppState, 'addEventListener').mockClear();
    const hook = await renderHook(() => useToday());
    jest.setSystemTime(new Date(2026, 11, 24, 9));
    await act(async () => listen.mock.calls.forEach(([, run]) => run('active')));
    expect(day(hook)).toBe(24);
    await hook.unmount();
  });
});

describe('recordatorios programados', () => {
  const NOW = new Date(2026, 11, 30, 10);
  const pending = new Set<string>();
  const schedule = jest.mocked(Notifications.scheduleNotificationAsync);
  beforeEach(() => {
    pending.clear();
    schedule.mockClear().mockImplementation(async ({ identifier }) => {
      pending.add(identifier!);
      return identifier!;
    });
    jest
      .mocked(Notifications.cancelScheduledNotificationAsync)
      .mockImplementation(async (id) => void pending.delete(id));
    jest
      .mocked(Notifications.getPermissionsAsync)
      .mockImplementation(async () => ({ granted: true }) as never);
  });

  test('con menos apartados que antes, el que sobra se cancela', async () => {
    await scheduleComeBack(['uno', 'dos', 'tres'], true, NOW);
    await scheduleComeBack(['uno'], true, NOW);
    expect([...pending]).toEqual(['volver-0']);
  });

  test('Android los programa para un instante, que es lo que admite', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await scheduleComeBack(['uno', 'dos'], true, NOW);
    expect(schedule.mock.calls.map(([{ trigger }]) => trigger)).toEqual([
      { type: 'date', date: new Date(2026, 11, 31, 19, 30), channelId: 'volver' },
      { type: 'date', date: new Date(2027, 0, 1, 19, 30), channelId: 'volver' },
    ]);
  });
});

describe('accesibilidad del teléfono', () => {
  const plain = usePreferences.getState().accessibility;
  /** Reloj propio: sigue entre pruebas, como el estado de los menús. */
  let now = Date.now();
  afterEach(() => {
    usePreferences.setState({ accessibility: plain });
    useSystemAccessibility.setState({ reduceMotion: false, screenReader: false });
  });

  test.each(['en LUMEN', 'en el teléfono'])(
    'con «reducir movimiento» %s los menús no se deslizan',
    (where) => {
      if (where === 'en LUMEN') usePreferences.getState().setAccessibility('reduceMotion', true);
      else useSystemAccessibility.setState({ reduceMotion: true });
      now += 10_000;
      jest.spyOn(Date, 'now').mockImplementation(() => now);
      showChrome();
      const timing = jest.spyOn(Animated, 'timing');
      now += 1_000;
      chromeScrollTracker()(100, 600, 4000);
      expect(timing.mock.calls.map(([, { duration }]) => duration)).toEqual([0, 0]);
      now += 1_000;
      showChrome();
    },
  );

  test('encender VoiceOver con la app abierta se nota sin volver a abrirla', async () => {
    const listen = jest.spyOn(AccessibilityInfo, 'addEventListener').mockClear();
    const stop = followSystemAccessibility();
    const turned = listen.mock.calls.find(([event]) => event === 'screenReaderChanged')![1];
    (turned as (on: boolean) => void)(true);
    expect(useSystemAccessibility.getState().screenReader).toBe(true);
    stop();
  });
});
