/** Tiny in-memory stand-in for the Admin Firestore calls the account code uses. */
export type Store = Record<string, Record<string, Record<string, unknown>>>;

export function fakeDb(store: Store) {
  const docRef = (name: string, id: string) => ({
    id, path: `${name}/${id}`,
    get: async () => ({ id, exists: id in (store[name] ?? {}), data: () => store[name]?.[id] }),
    delete: async () => { delete store[name]?.[id]; },
  });
  const query = (name: string, field: string, value: unknown, max = Infinity) => ({
    limit: (n: number) => query(name, field, value, n),
    get: async () => {
      const docs = Object.entries(store[name] ?? {}).filter(([, d]) => d[field] === value).slice(0, max)
        .map(([id, d]) => ({ id, ref: docRef(name, id), data: () => d }));
      return { docs, size: docs.length, empty: docs.length === 0 };
    },
  });
  return {
    collection: (name: string) => ({ doc: (id: string) => docRef(name, id), where: (f: string, _op: "==", v: unknown) => query(name, f, v) }),
    batch: () => { const ops: (() => Promise<void>)[] = []; return { delete: (ref: { delete: () => Promise<void> }) => { ops.push(ref.delete); }, commit: async () => { for (const op of ops) await op(); } }; },
  };
}
