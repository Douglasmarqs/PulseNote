"use strict";

// Firestore em memória, suficiente para os testes do painel administrativo:
// doc get/set(merge)/update/create, add, where/orderBy/limit, batch,
// runTransaction e getAll. Valores FieldValue.increment são somados.

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function applyIncrements(previous = {}, next = {}) {
  const out = { ...previous };
  for (const [key, value] of Object.entries(next)) {
    if (value && typeof value === "object" && "__inc" in value) out[key] = (Number(previous[key]) || 0) + value.__inc;
    else if (value && typeof value === "object" && !Array.isArray(value) && previous[key] && typeof previous[key] === "object") out[key] = applyIncrements(previous[key], value);
    else out[key] = clone(value);
  }
  return out;
}

function memoryFirestore(seed = {}) {
  const data = new Map();
  for (const [collection, docs] of Object.entries(seed)) {
    for (const [id, value] of Object.entries(docs)) data.set(`${collection}/${id}`, clone(value));
  }
  let auto = 0;
  const snap = (path, id) => ({ id, exists: data.has(path), data: () => clone(data.get(path)) });
  const write = (path, value, options) => {
    if (options?.merge) data.set(path, applyIncrements(data.get(path) || {}, value));
    else data.set(path, applyIncrements({}, value));
  };
  const docRef = (collection, id = `auto${++auto}`) => {
    const path = `${collection}/${id}`;
    return {
      id, path, collection,
      get: async () => snap(path, id),
      set: async (value, options) => write(path, value, options),
      update: async (value) => {
        if (!data.has(path)) throw Object.assign(new Error("not-found"), { code: 5 });
        write(path, value, { merge: true });
      },
      create: async (value) => {
        if (data.has(path)) throw Object.assign(new Error("already-exists"), { code: 6 });
        write(path, value);
      },
    };
  };
  const query = (collection, filters = [], order = null, max = Infinity) => ({
    where: (field, op, value) => query(collection, [...filters, [field, op, value]], order, max),
    orderBy: (field, dir = "asc") => query(collection, filters, [field, dir], max),
    limit: (n) => query(collection, filters, order, n),
    get: async () => {
      let rows = [...data.entries()].filter(([path]) => path.startsWith(`${collection}/`) && path.split("/").length === 2)
        .map(([path, value]) => ({ id: path.split("/")[1], value }));
      for (const [field, op, expected] of filters) {
        rows = rows.filter(({ value }) => {
          const actual = value[field];
          if (op === "==") return actual === expected;
          if (op === ">=") return actual >= expected;
          if (op === ">") return actual > expected;
          if (op === "<=") return actual <= expected;
          if (op === "<") return actual < expected;
          return false;
        });
      }
      if (order) rows.sort((a, b) => String(a.value[order[0]] ?? "").localeCompare(String(b.value[order[0]] ?? "")) * (order[1] === "desc" ? -1 : 1));
      const docs = rows.slice(0, max).map(({ id, value }) => ({ id, exists: true, data: () => clone(value) }));
      return { docs, size: docs.length, empty: !docs.length };
    },
  });
  const db = {
    data,
    collection: (name) => ({
      ...query(name),
      doc: (id) => docRef(name, id),
      add: async (value) => { const ref = docRef(name); await ref.set(value); return ref; },
    }),
    batch: () => {
      const ops = [];
      return {
        set: (ref, value, options) => ops.push(() => write(ref.path, value, options)),
        update: (ref, value) => ops.push(() => write(ref.path, value, { merge: true })),
        create: (ref, value) => ops.push(() => write(ref.path, value)),
        delete: (ref) => ops.push(() => data.delete(ref.path)),
        commit: async () => { ops.forEach((op) => op()); },
      };
    },
    runTransaction: async (fn) => fn({
      get: async (ref) => snap(ref.path, ref.id),
      set: (ref, value, options) => write(ref.path, value, options),
      update: (ref, value) => write(ref.path, value, { merge: true }),
      create: (ref, value) => {
        if (data.has(ref.path)) throw Object.assign(new Error("already-exists"), { code: 6 });
        write(ref.path, value);
      },
    }),
    getAll: async (...refs) => refs.map((ref) => snap(ref.path, ref.id)),
    read: (path) => clone(data.get(path)),
  };
  const firestore = () => db;
  firestore.FieldValue = { increment: (n) => ({ __inc: n }) };
  return { db, firestore };
}

module.exports = { memoryFirestore };
