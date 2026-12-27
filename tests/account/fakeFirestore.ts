/** Tiny in-memory stand-in for the Admin Firestore calls the account code uses. */
export type Store = Record<string, Record<string, Record<string, unknown>>>;

export function fakeDb(store: Store) {
  const docRef = (name: string, id: string) => ({
    id, path: `${name}/${id}`,
    get: async () => ({ id, exists: id in (store[name] ?? {}), data: () => store[name]?.[id] }),
    delete: async () => { delete store[name]?.[id]; },
    set: async (data: Record<string, unknown>) => { (store[name] ??= {})[id] = data; },
  });
  const query = (name: string, field: string, value: unknown, max = Infinity) => ({
    limit: (n: number) => query(name, field, value, n),
    get: async () => {
      const docs = Object.entries(store[name] ?? {}).filter(([, d]) => d[field] === value).slice(0, max)
        .map(([id, d]) => ({ id, ref: docRef(name, id), data: () => d }));
      return { docs, size: docs.length, empty: docs.length === 0 };
    },
  });
  type Ref = ReturnType<typeof docRef>;
  return {
    // Like Firestore: writes land together at the end, not at all if the work throws, and never before a read.
    runTransaction: async <T>(work: (tx: unknown) => Promise<T>): Promise<T> => {
      const writes: (() => Promise<void>)[] = [];
      const result = await work({
        get: (ref: Ref) => { if (writes.length) throw new Error("read after write"); return ref.get(); },
        set: (ref: Ref, data: Record<string, unknown>) => { writes.push(() => ref.set(data)); },
        delete: (ref: Ref) => { writes.push(ref.delete); },
      });
      for (const write of writes) await write();
      return result;
    },
    collection: (name: string) => ({ doc: (id: string) => docRef(name, id), where: (f: string, _op: "==", v: unknown) => query(name, f, v) }),
    batch: () => { const ops: (() => Promise<void>)[] = []; return { delete: (ref: { delete: () => Promise<void> }) => { ops.push(ref.delete); }, commit: async () => { for (const op of ops) await op(); } }; },
  };
}
