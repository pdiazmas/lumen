import { migrate, NewerSchemaError, type VersionedDb } from '../messaging/schemaVersion';

function fakeDb(version = 0, failOn?: string) {
  const state = { version, saved: version, ran: [] as string[] };
  const db: VersionedDb = {
    getFirstAsync: async <T>() => ({ user_version: state.version }) as T,
    execAsync: async (sql) => {
      if (sql === failOn) throw new Error('disco lleno');
      const set = /^PRAGMA user_version = (\d+)$/.exec(sql);
      if (set) state.version = Number(set[1]);
      else if (sql === 'COMMIT') state.saved = state.version;
      else if (sql === 'ROLLBACK') state.version = state.saved;
      else if (sql !== 'BEGIN') state.ran.push(sql);
    },
  };
  return { db, state };
}

describe('versión del esquema de la base local (EST-79)', () => {
  test('una base nueva aplica todos los pasos en orden', async () => {
    const { db, state } = fakeDb();
    await migrate(db, ['uno', 'dos']);
    expect(state).toMatchObject({ ran: ['uno', 'dos'], saved: 2 });
  });

  test('una base al día no repite nada y una a medias solo aplica lo que falta', async () => {
    const done = fakeDb(2);
    await migrate(done.db, ['uno', 'dos']);
    expect(done.state.ran).toEqual([]);
    const half = fakeDb(1);
    await migrate(half.db, ['uno', 'dos']);
    expect(half.state).toMatchObject({ ran: ['dos'], saved: 2 });
  });

  test('si un paso falla, la versión se queda en la anterior', async () => {
    const { db, state } = fakeDb(0, 'dos');
    await expect(migrate(db, ['uno', 'dos'])).rejects.toThrow('disco lleno');
    expect(state).toMatchObject({ ran: ['uno'], saved: 1, version: 1 });
  });

  test('una base de una app más nueva no se toca', async () => {
    const { db, state } = fakeDb(3);
    await expect(migrate(db, ['uno', 'dos'])).rejects.toBeInstanceOf(NewerSchemaError);
    expect(state.ran).toEqual([]);
  });
});
