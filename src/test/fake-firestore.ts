/**
 * A small in-memory stand-in for the parts of the firebase-admin Firestore API the ban code and
 * pool routes use: doc get/set/update/delete, where (==, in) chains, limit, batches.
 */
// Documents are loosely typed on purpose; tests read them back field by field.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DocData = Record<string, any>;
export type Collections = Record<string, Record<string, DocData>>;

type Filter = { field: string; op: string; value: unknown };

export function fakeFirestore(cols: Collections) {
  const store = (col: string) => (cols[col] ||= {});

  const refFor = (col: string, id: string) => {
    const ref = {
      id,
      path: `${col}/${id}`,
      get: async () => snap(col, id),
      set: async (data: DocData, opts?: { merge?: boolean }) => {
        store(col)[id] = opts?.merge ? { ...(store(col)[id] || {}), ...data } : { ...data };
      },
      update: async (data: DocData) => {
        if (!store(col)[id]) throw new Error(`No document to update: ${col}/${id}`);
        store(col)[id] = { ...store(col)[id], ...data };
      },
      delete: async () => {
        delete store(col)[id];
      },
      collection: (sub: string) => collectionFor(`${col}/${id}/${sub}`),
    };
    return ref;
  };

  const snap = (col: string, id: string) => {
    const data = cols[col]?.[id];
    return { id, exists: Boolean(data), data: () => (data ? { ...data } : undefined), ref: refFor(col, id) };
  };

  const matches = (data: DocData, f: Filter) =>
    f.op === "in" ? (f.value as unknown[]).includes(data[f.field]) : data[f.field] === f.value;

  const query = (col: string, filters: Filter[], max?: number) => ({
    where: (field: string, op: string, value: unknown) => query(col, [...filters, { field, op, value }], max),
    limit: (n: number) => query(col, filters, n),
    get: async () => {
      let ids = Object.keys(cols[col] || {}).filter((id) => filters.every((f) => matches(cols[col][id], f)));
      if (max !== undefined) ids = ids.slice(0, max);
      const docs = ids.map((id) => snap(col, id));
      return {
        docs,
        empty: docs.length === 0,
        size: docs.length,
        forEach: (fn: (d: (typeof docs)[number]) => void) => docs.forEach(fn),
      };
    },
  });

  const collectionFor = (col: string) => ({
    doc: (id: string) => refFor(col, id),
    where: (field: string, op: string, value: unknown) => query(col, [{ field, op, value }]),
    limit: (n: number) => query(col, [], n),
    get: () => query(col, []).get(),
  });

  type Ref = ReturnType<typeof refFor>;
  const batch = () => {
    const ops: (() => Promise<void>)[] = [];
    return {
      set: (ref: Ref, data: DocData, opts?: { merge?: boolean }) => void ops.push(() => ref.set(data, opts)),
      update: (ref: Ref, data: DocData) => void ops.push(() => ref.update(data)),
      delete: (ref: Ref) => void ops.push(() => ref.delete()),
      commit: async () => {
        for (const op of ops) await op();
      },
    };
  };

  const runTransaction = async <T>(
    fn: (tx: {
      get: (ref: Ref) => ReturnType<Ref["get"]>;
      set: (ref: Ref, data: DocData, opts?: { merge?: boolean }) => void;
      delete: (ref: Ref) => void;
    }) => Promise<T>
  ): Promise<T> => {
    const writes: (() => Promise<void>)[] = [];
    const result = await fn({
      get: (ref) => ref.get(),
      set: (ref, data, opts) => void writes.push(() => ref.set(data, opts)),
      delete: (ref) => void writes.push(() => ref.delete()),
    });
    for (const w of writes) await w();
    return result;
  };

  return { collection: collectionFor, batch, runTransaction };
}
