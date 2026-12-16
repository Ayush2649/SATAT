// A tiny in-memory stand-in for the parts of Firestore Admin these tests use.
export type Row = Record<string, any>;

export function makeFakeDb(seed: Record<string, Record<string, Row>> = {}) {
  const data: Record<string, Record<string, Row>> = {};
  for (const [name, docs] of Object.entries(seed)) data[name] = { ...docs };
  const writes: Array<{ collection: string; id: string; data: Row }> = [];
  let auto = 0;

  const snap = (id: string, row: Row | undefined) => ({ id, exists: row !== undefined, data: () => row });

  function query(name: string, filters: Array<[string, any]>) {
    const run = () => {
      const docs = Object.entries(data[name] ?? {})
        .filter(([, row]) => filters.every(([field, value]) => row[field] === value))
        .map(([id, row]) => ({ ...snap(id, row), ref: docRef(name, id) }));
      return { empty: docs.length === 0, docs, size: docs.length };
    };
    return {
      where: (field: string, _op: string, value: any) => query(name, [...filters, [field, value]]),
      limit: (n: number) => ({ get: async () => { const r = run(); const docs = r.docs.slice(0, n); return { empty: docs.length === 0, docs, size: docs.length }; } }),
      get: async () => run(),
    };
  }

  function docRef(name: string, id: string) {
    return {
      id,
      get: async () => snap(id, data[name]?.[id]),
      set: async (row: Row, opts?: { merge?: boolean }) => {
        data[name] = data[name] ?? {};
        data[name][id] = opts?.merge ? { ...(data[name][id] ?? {}), ...row } : { ...row };
        writes.push({ collection: name, id, data: row });
      },
      update: async (row: Row) => {
        data[name] = data[name] ?? {};
        data[name][id] = { ...(data[name][id] ?? {}), ...row };
        writes.push({ collection: name, id, data: row });
      },
      delete: async () => { if (data[name]) delete data[name][id]; },
    };
  }

  const db = {
    collection: (name: string) => ({
      doc: (id: string) => docRef(name, id),
      where: (field: string, _op: string, value: any) => query(name, [[field, value]]),
      add: async (row: Row) => { const id = `auto_${++auto}`; await docRef(name, id).set(row); return { id }; },
      get: async () => query(name, []).get(),
    }),
  };
  return { db, data, writes };
}
