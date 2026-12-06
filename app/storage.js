import { examples } from './memory.mjs';

const database = new Promise((resolve, reject) => {
  const request = indexedDB.open('recall-folio', 1);
  request.onupgradeneeded = () => {
    const db = request.result;
    db.createObjectStore('personal', { keyPath: 'id' });
    const demo = db.createObjectStore('demo', { keyPath: 'id' });
    for (const example of examples) demo.add(example);
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

async function transaction(shelf, access, operation) {
  const db = await database;
  return new Promise((resolve, reject) => {
    const tx = db.transaction(shelf, access);
    const request = operation(tx.objectStore(shelf));
    tx.oncomplete = () => resolve(request?.result);
    tx.onabort = () => reject(tx.error || Error('写入中断'));
    tx.onerror = () => reject(tx.error || Error('档案读写失败'));
  });
}

export function list(shelf) {
  return transaction(shelf, 'readonly', store => store.getAll());
}

export function add(shelf, record) {
  return transaction(shelf, 'readwrite', store => store.add(record));
}

export function remove(shelf, id) {
  return transaction(shelf, 'readwrite', store => store.delete(id));
}

// Read and modify in one transaction so edits from another tab are retained.
export function change(shelf, id, modify) {
  return transaction(shelf, 'readwrite', store => {
    const request = store.get(id);
    request.onsuccess = () => {
      if (!request.result) return store.transaction.abort();
      modify(request.result);
      store.put(request.result);
    };
  });
}
