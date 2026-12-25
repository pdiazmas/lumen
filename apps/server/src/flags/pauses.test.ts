import { FlagService } from '@lumen/flags';
import type { Staff } from '@lumen/staff';
import { applyPauses } from './pauses';

test('si la base del personal no contesta, lo que estaba en pausa sigue en pausa (D-184)', async () => {
  const flags = new FlagService(['social', 'banco']);
  const current = jest.fn(async () => new Map([['banco', {}]]));
  const staff = { pauses: { current } } as unknown as Staff;
  await applyPauses(flags, staff);
  expect(flags.enabledPillars()).toEqual(['social']);
  current.mockRejectedValueOnce(new Error('sin base'));
  await applyPauses(flags, staff);
  expect(flags.enabledPillars()).toEqual(['social']);
  current.mockResolvedValueOnce(new Map());
  await applyPauses(flags, staff);
  expect(flags.enabledPillars()).toEqual(['social', 'banco']);
});
