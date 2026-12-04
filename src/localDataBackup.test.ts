import { BACKUP_FORMAT, BACKUP_VERSION, createLocalBackup, parseLocalBackup, restoreLocalBackup, LOCAL_DATA_KEYS } from './localDataBackup';

const assert = (condition: unknown, message: string): void => { if (!condition) throw new Error(message); };
const storage = new Map<string, string>();
const mockStorage: Storage = {
    get length() { return storage.size; },
    clear: () => storage.clear(),
    getItem: (key) => storage.get(key) ?? null,
    key: (index) => [...storage.keys()][index] ?? null,
    removeItem: (key) => { storage.delete(key); },
    setItem: (key, value) => { storage.set(key, String(value)); },
};

mockStorage.setItem(LOCAL_DATA_KEYS.transactions, JSON.stringify({ version: 2, transactions: [{ id: 't1', date: '2025-04-01', kind: 'expense', amount: 1234, category: '식비', payment_method: '카드', memo: '', created_at: '2025-04-01T00:00:00.000Z', updated_at: '2025-04-01T00:00:00.000Z' }] }));
mockStorage.setItem(LOCAL_DATA_KEYS.monthlyBudgets, JSON.stringify({ version: 1, budgets: { '2025-04': 10000 } }));
mockStorage.setItem(LOCAL_DATA_KEYS.fixedExpenses, JSON.stringify({ version: 1, items: [], generations: [] }));
const backup = createLocalBackup(mockStorage);
assert(backup.format === BACKUP_FORMAT && backup.version === BACKUP_VERSION, 'backup envelope version');
assert(parseLocalBackup(JSON.parse(JSON.stringify(backup))).data.transactions === backup.data.transactions, 'backup parse keeps raw legacy storage bytes');

mockStorage.setItem(LOCAL_DATA_KEYS.transactions, 'old-transactions');
mockStorage.setItem(LOCAL_DATA_KEYS.categoryBudgets, 'old-category-budgets');
restoreLocalBackup(backup, mockStorage);
assert(mockStorage.getItem(LOCAL_DATA_KEYS.transactions) === backup.data.transactions, 'restore replaces existing data with exact raw payload');
assert(mockStorage.getItem(LOCAL_DATA_KEYS.categoryBudgets) === null, 'restore removes local keys absent from chosen backup');

const beforeInvalid = JSON.stringify([...storage.entries()]);
let rejected = false;
try { restoreLocalBackup({ ...backup, data: { ...backup.data, transactions: '{invalid' } }, mockStorage); }
catch { rejected = true; }
assert(rejected, 'invalid backup is rejected');
assert(JSON.stringify([...storage.entries()]) === beforeInvalid, 'invalid backup leaves storage unchanged');

const rollbackStorage = new Map<string, string>([[LOCAL_DATA_KEYS.transactions, 'previous']]);
let writes = 0;
const failingStorage: Storage = {
    ...mockStorage,
    getItem: (key) => rollbackStorage.get(key) ?? null,
    removeItem: (key) => { rollbackStorage.delete(key); },
    setItem: (key, value) => { writes += 1; if (writes === 2) throw new Error('quota'); rollbackStorage.set(key, String(value)); },
};
rejected = false;
try { restoreLocalBackup(backup, failingStorage); } catch { rejected = true; }
assert(rejected && rollbackStorage.get(LOCAL_DATA_KEYS.transactions) === 'previous', 'failed restore attempts rollback');
console.log('local backup validation, raw preservation, overwrite confirmation boundary, and rollback: ok');
