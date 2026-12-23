const DB_NAME = 'homeorganizer';
const DB_VERSION = 3;
const stores = ['tasks', 'dailyPlans', 'streaks', 'settings', 'learningPatterns', 'taskSwaps'];
let connection;
// Reuse a rendered view only until the next successful write, including writes in other tabs.
const changes = typeof BroadcastChannel === 'function' ? new BroadcastChannel(DB_NAME) : null;
let revision = 0;
if (changes)
  changes.onmessage = () => {
    revision++;
  };
window.addEventListener('pageshow', (event) => {
  if (event.persisted) revision++;
});

function openDB() {
  if (connection) return connection;
  connection = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const database = req.result;
      for (const name of stores) {
        if (database.objectStoreNames.contains(name)) continue;
        const keyPath = name === 'dailyPlans' ? 'date' : name === 'settings' ? 'key' : 'id';
        const autoIncrement = ['tasks', 'learningPatterns', 'taskSwaps'].includes(name);
        database.createObjectStore(name, { keyPath, autoIncrement });
      }
      const tasks = req.transaction.objectStore('tasks');
      if (!tasks.indexNames.contains('nextDue')) tasks.createIndex('nextDue', 'nextDue');
    };
    req.onblocked = () => reject(new Error('Bitte schließe andere HomeOrganizer-Tabs und lade neu.'));
    req.onsuccess = () => {
      const database = req.result;
      database.onversionchange = () => {
        database.close();
        connection = null;
      };
      database.onclose = () => {
        connection = null;
      };
      resolve(database);
    };
    req.onerror = () => reject(req.error);
  }).catch((error) => {
    connection = null;
    throw error;
  });
  return connection;
}

function result(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// Only await requests on this transaction inside the callback. Report success after commit.
async function transaction(names, mode, action) {
  const database = await openDB();
  const tx = database.transaction(names, mode);
  const completed = new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error || new Error('Speichern abgebrochen'));
  });
  const store = (name) => tx.objectStore(name);
  try {
    const value = await action(store, result);
    await completed;
    if (mode === 'readwrite') {
      revision++;
      changes?.postMessage('changed');
    }
    return value;
  } catch (error) {
    try {
      tx.abort();
    } catch {
      /* Already aborted */
    }
    await completed.catch(() => {});
    throw error;
  }
}

function collection(name) {
  const request = (mode, run) => transaction(name, mode, (store) => result(run(store(name))));
  return {
    add: (value) => request('readwrite', (s) => s.add(value)),
    put: (value) => request('readwrite', (s) => s.put(value)),
    del: (key) => request('readwrite', (s) => s.delete(key)),
    clear: () => request('readwrite', (s) => s.clear()),
    get: (key) => request('readonly', (s) => s.get(key)),
    list: (range) => request('readonly', (s) => s.getAll(range))
  };
}

const db = Object.fromEntries(stores.map((name) => [name, collection(name)]));
db.tasks.listDueThrough = (key) =>
  transaction('tasks', 'readonly', (store) =>
    result(store('tasks').index('nextDue').getAll(IDBKeyRange.upperBound(key)))
  );
db.transaction = transaction;
db.revision = () => revision;
db.snapshot = () =>
  transaction(stores, 'readonly', async (store) =>
    Object.fromEntries(
      await Promise.all(stores.map(async (name) => [name, await result(store(name).getAll())]))
    )
  );
db.replace = (data) =>
  transaction(stores, 'readwrite', (store) => {
    for (const name of stores) {
      const table = store(name);
      table.clear();
      for (const row of data[name] || []) table.add(row);
    }
  });
window.HomeDB = db;
