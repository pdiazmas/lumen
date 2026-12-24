import * as Notifications from 'expo-notifications';
import { cancelEveryReminder, MAX_DAYS, scheduleComeBack } from '@/shell/comeBack';

const schedule = jest.mocked(Notifications.scheduleNotificationAsync);
const NOW = new Date(2026, 11, 23, 10, 0, 0);

describe('Recordatorios para volver a la app', () => {
  beforeEach(() => jest.clearAllMocks());

  test('uno por día, a las 19:30 de donde se esté, con sonido y sin pasar del máximo de días', async () => {
    await scheduleComeBack(['uno', 'dos', 'tres', 'cuatro', 'cinco'], true, NOW);
    expect(schedule).toHaveBeenCalledTimes(MAX_DAYS);
    const [first] = schedule.mock.calls[0]!;
    expect(first.content).toEqual({ title: 'LUMEN', body: 'uno', sound: true });
    expect(first.trigger).toEqual({
      type: 'calendar',
      year: 2026,
      month: 12,
      day: 24,
      hour: 19,
      minute: 30,
      repeats: false,
    });
  });

  test('apagados o sin permiso, se cancelan y no se programa nada', async () => {
    await scheduleComeBack(['uno'], false, NOW);
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('volver-0');
    expect(schedule).not.toHaveBeenCalled();

    jest
      .mocked(Notifications.getPermissionsAsync)
      .mockResolvedValueOnce({ granted: false } as never);
    await scheduleComeBack(['uno'], true, NOW);
    expect(schedule).not.toHaveBeenCalled();
  });

  test('apagarlos mientras se programan no deja ninguno', async () => {
    const pending = new Set<string>();
    schedule.mockImplementation(async ({ identifier }) => {
      await new Promise((done) => setTimeout(done, 2));
      pending.add(identifier!);
      return identifier!;
    });
    jest
      .mocked(Notifications.cancelScheduledNotificationAsync)
      .mockImplementation(async (id) => void pending.delete(id));
    jest
      .mocked(Notifications.cancelAllScheduledNotificationsAsync)
      .mockImplementation(async () => pending.clear());
    const scheduling = scheduleComeBack(['uno', 'dos'], true, NOW);
    await scheduleComeBack(['uno', 'dos'], false, NOW);
    await scheduling;
    expect([...pending]).toEqual([]);

    const again = scheduleComeBack(['uno', 'dos'], true, NOW);
    await cancelEveryReminder();
    await again;
    expect([...pending]).toEqual([]);
  });
});
