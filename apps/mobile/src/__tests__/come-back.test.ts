import * as Notifications from 'expo-notifications';
import { MAX_DAYS, scheduleComeBack } from '@/shell/comeBack';

const schedule = jest.mocked(Notifications.scheduleNotificationAsync);
const NOW = new Date(2026, 11, 23, 10, 0, 0);

describe('Recordatorios para volver a la app', () => {
  beforeEach(() => jest.clearAllMocks());

  test('uno por día, por la tarde, con sonido y sin pasar del máximo de días', async () => {
    await scheduleComeBack(['uno', 'dos', 'tres', 'cuatro', 'cinco'], true, NOW);
    expect(schedule).toHaveBeenCalledTimes(MAX_DAYS);
    const [first] = schedule.mock.calls[0]!;
    expect(first.content).toEqual({ title: 'LUMEN', body: 'uno', sound: true });
    expect(first.trigger).toMatchObject({ date: new Date(2026, 11, 24, 19, 30, 0) });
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
});
