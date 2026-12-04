import { accountSyncSecurity, applyImportConflictPolicy, buildMigrationReview, importLocalMigration, previewBackupFiles, previewLocalMigration, syncRepositoryTestSeams } from './syncRepositories';
import type { LocalSyncData } from './syncRepositories';
import { LOCAL_DATA_KEYS } from './localDataBackup';

const storageData = new Map<string, string>([
    [LOCAL_DATA_KEYS.transactions, JSON.stringify({ version: 2, transactions: [{ id: 'legacy-row-1', date: '2026-01-02', kind: 'expense', amount: 1250, category: '식비', payment_method: '카드', memo: '' }] })],
    [LOCAL_DATA_KEYS.categories, JSON.stringify([{ name: '식비', kind: 'expense' }])],
    [LOCAL_DATA_KEYS.monthlyBudgets, JSON.stringify({ version: 1, budgets: { '2026-01': 9000 } })],
    [LOCAL_DATA_KEYS.categoryBudgets, JSON.stringify({ version: 1, budgets: { '2026-01': { '식비': 5000 } } })],
    [LOCAL_DATA_KEYS.fixedExpenses, JSON.stringify({ version: 1, items: [{ id: 'legacy-fixed-1', name: '월세', amount: 500, category: '주거·공과금', payment_method: '계좌이체', due_day: 1, memo: '', active: true, type: 'expense', recurrence: 'monthly', start_date: '2026-01-01', due_month: 1, created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z' }], generations: [{ month: '2026-01', fixed_expense_id: 'legacy-fixed-1', transaction_id: 'legacy-row-1', occurrence_date: '2026-01-02', status: 'completed', snapshot: { name: '월세', date: '2026-01-02', amount: 500, category: '주거·공과금', payment_method: '계좌이체', memo: '', kind: 'expense' } }] })],
    [LOCAL_DATA_KEYS.fontSize, '1'],
]);
let writeAttempts = 0;
const storage = {
    getItem: (key: string) => storageData.get(key) ?? null,
    setItem: () => { writeAttempts += 1; throw new Error('preview must be read-only'); },
    removeItem: () => { writeAttempts += 1; throw new Error('preview must be read-only'); },
} as unknown as Storage;

const localPreview = previewLocalMigration(storage);
if (JSON.stringify(localPreview.counts) !== JSON.stringify({ monthlyBudgets: 1, categoryBudgets: 1, fixedExpenses: 1, generations: 1 })) throw new Error(`preview reports synthetic source counts: ${JSON.stringify(localPreview.counts)}`);
const pcBackup = {
    format: 'dalgeul-local-data-backup', version: 1, createdAt: '2026-01-01T00:00:00.000Z', data: {
        transactions: JSON.stringify([]),
        categories: JSON.stringify([]),
        monthlyBudgets: JSON.stringify({ version: 1, budgets: { '2026-01': 9000, '2026-02': 7000 } }),
        categoryBudgets: JSON.stringify({ version: 1, budgets: { '2026-01': { '식비': 5000 } } }),
        fixedExpenses: JSON.stringify({ version: 1, items: [], generations: [] }),
        fontSize: '1',
    }
};
const phoneBackup = {
    format: 'dalgeul-local-data-backup', version: 1, createdAt: '2026-01-02T00:00:00.000Z', data: {
        transactions: JSON.stringify([]),
        categories: JSON.stringify([]),
        monthlyBudgets: JSON.stringify({ version: 1, budgets: { '2026-01': 12000, '2026-03': 6000 } }),
        categoryBudgets: JSON.stringify({ version: 1, budgets: { '2026-01': { '식비': 5000 } } }),
        fixedExpenses: JSON.stringify({ version: 1, items: [], generations: [] }),
        fontSize: '1',
    }
};
const multiPreview = previewBackupFiles([{ name: 'PC.json', value: pcBackup }, { name: 'Phone.json', value: phoneBackup }], storage);
if (multiPreview.sources.length !== 3 || multiPreview.exactDuplicates !== 3 || multiPreview.conflicts.length !== 1) throw new Error(`multi-backup preview distinguishes duplicate and conflicting keys: ${multiPreview.sources.length}/${multiPreview.exactDuplicates}/${multiPreview.conflicts.length}`);
if (multiPreview.conflicts[0].incoming.amount !== 12000 || multiPreview.conflicts[0].existing.amount !== 9000) throw new Error('file conflict preview preserves both source values');
if (writeAttempts !== 0) throw new Error('preview must never modify local storage');
if (!storageData.get(LOCAL_DATA_KEYS.transactions)?.includes('legacy-row-1')) throw new Error('local source must remain byte-preserved');

const calls: Array<{ table: string; method: string; args: unknown[] }> = [];
let userId: string | null = null;
let accountData: Record<string, unknown> = { transactions: [{ id: 'server-transaction-1' }], categories: [{ name: '서버 항목', kind: 'expense' }], monthlyBudgets: [{ month: '2026-01', amount: 3000 }], categoryBudgets: [{ month: '2026-01', category: '식비', amount: 2000 }], fixedExpenses: [], generations: [] };
let importResult: Record<string, number> | null = null;
const client = {
    auth: { getUser: async () => ({ data: { user: userId ? { id: userId } : null }, error: userId ? null : { message: 'unauthenticated' } }) },
    from(table: string) {
        const query: Record<string, unknown> = {};
        query.select = (...args: unknown[]) => { calls.push({ table, method: 'select', args }); return query; };
        query.eq = (...args: unknown[]) => { calls.push({ table, method: 'eq', args }); return query; };
        query.order = (...args: unknown[]) => { calls.push({ table, method: 'order', args }); return query; };
        query.maybeSingle = async () => ({ data: null, error: null });
        query.single = async () => ({ data: null, error: null });
        query.then = (resolve: (value: unknown) => unknown) => Promise.resolve(resolve({ data: [], error: null }));
        return query;
    },
    rpc: async (name: string, args: unknown) => {
        calls.push({ table: name, method: 'rpc', args: [args] });
        if (name === 'export_dalgeul_account_data') return { data: { format: 'dalgeul-account-data-backup', data: accountData }, error: null };
        if (name === 'import_dalgeul_local_data') return { data: importResult, error: null };
        return { data: null, error: { message: `Unexpected RPC ${name}` } };
    },
};
syncRepositoryTestSeams.setClientForTest(client);

const rejectsAuth = async (operation: () => Promise<unknown>) => {
    try { await operation(); } catch (error) { return error instanceof Error && error.message.includes('로그인 세션이 없거나 만료'); }
    return false;
};
const expectScopedQuery = async (operation: () => Promise<unknown>, table: string, owner: string) => {
    calls.length = 0;
    await operation();
    if (!calls.some((call) => call.table === table && call.method === 'eq' && call.args[0] === 'user_id' && call.args[1] === owner)) throw new Error(`${table} query must scope the current owner`);
};
const createRejectingClient = (error: { message: string; code: string }) => ({
    auth: client.auth,
    from(table: string) {
        const query: Record<string, unknown> = {};
        query.insert = (payload: unknown) => { calls.push({ table, method: 'insert', args: [payload] }); return query; };
        query.select = () => query;
        query.single = async () => ({ data: null, error });
        return query;
    },
    rpc: client.rpc,
});
if (!await rejectsAuth(() => accountSyncSecurity.listOwnRows('monthly_budgets'))) throw new Error('unauthenticated repository request should fail');
if (calls.length !== 0) throw new Error('unauthenticated requests must not issue table queries');
if (!await rejectsAuth(() => importLocalMigration(localPreview.normalized, 'keep-server'))) throw new Error('unauthenticated import should fail');
if (calls.length !== 0 || writeAttempts !== 0) throw new Error('unauthenticated import must not query or mutate either store');

userId = 'owner-A';
await accountSyncSecurity.listOwnRows('monthly_budgets');
if (!calls.some((call) => call.method === 'eq' && call.args[0] === 'user_id' && call.args[1] === 'owner-A')) throw new Error('read query should be filtered to the authenticated owner');
await expectScopedQuery(() => accountSyncSecurity.listOwnRows('category_budgets'), 'category_budgets', 'owner-A');
await expectScopedQuery(() => accountSyncSecurity.listOwnRows('fixed_expenses'), 'fixed_expenses', 'owner-A');
await expectScopedQuery(() => accountSyncSecurity.listOwnRows('fixed_expense_generations'), 'fixed_expense_generations', 'owner-A');
syncRepositoryTestSeams.setClientForTest(createRejectingClient({ message: 'row-level security denied', code: '42501' }));
let forgedOwnerRejected = false;
try { await (await import('./syncRepositories')).recurringSyncRepository.create({ name: 'fixture', amount: 1, category: 'fixture', payment_method: 'fixture', due_day: 1, memo: '', active: true, type: 'expense', recurrence: 'monthly', start_date: '2026-01-01', due_month: 1 }); } catch { forgedOwnerRejected = true; }
if (!forgedOwnerRejected || !calls.some((call) => call.method === 'insert' && (call.args[0] as Record<string, unknown>).user_id === 'owner-A')) throw new Error('insert must bind owner from auth and surface an RLS rejection');
syncRepositoryTestSeams.setClientForTest(client);

const serverSnapshot = { monthlyBudgets: [{ month: '2026-01', amount: 3000, revision: 1 }], categoryBudgets: [{ month: '2026-01', category: '식비', amount: 2000, revision: 1 }], fixedExpenses: [], generations: [] };
const review = buildMigrationReview(localPreview, serverSnapshot);
if (review.serverConflicts.length !== 2) throw new Error('server conflicts are surfaced before import');
const keepServer = applyImportConflictPolicy(review, 'keep-server');
const takeImport = applyImportConflictPolicy(review, 'use-import');
if (keepServer.monthlyBudgets.length !== 0 || takeImport.monthlyBudgets[0]?.amount !== 9000) throw new Error('conflict choices must produce explicit outcomes');

const sourceForImport: LocalSyncData = { monthlyBudgets: [{ month: '2026-02', amount: 7000 }], categoryBudgets: [], fixedExpenses: localPreview.normalized.fixedExpenses, generations: localPreview.normalized.generations };
const countPayload = (payload: Record<string, unknown>) => ({ monthlyBudgets: (payload.monthlyBudgets as unknown[]).length, categoryBudgets: (payload.categoryBudgets as unknown[]).length, fixedExpenses: (payload.fixedExpenses as unknown[]).length, generations: (payload.generations as unknown[]).length });
importResult = countPayload(sourceForImport);
await importLocalMigration(sourceForImport, 'keep-server');
const importCallsAfterFirst = calls.filter((call) => call.table === 'import_dalgeul_local_data');
const firstPayload = importCallsAfterFirst[importCallsAfterFirst.length - 1]?.args[0] as { p_data: Record<string, unknown> };
if ('transactions' in firstPayload.p_data || 'categories' in firstPayload.p_data) throw new Error('import payload must exclude transactions/categories');
if (firstPayload.p_data.conflictPolicy !== 'keep-server') throw new Error('import RPC must receive the explicitly selected conflict policy');
if ((firstPayload.p_data.monthlyBudgets as unknown[]).length !== 1) throw new Error('local budget import payload should be sent to an existing account');
if ((accountData.transactions as Array<Record<string, unknown>>)[0].id !== 'server-transaction-1') throw new Error('existing server transaction must be preserved');

importResult = { ...countPayload(sourceForImport), monthlyBudgets: 999 };
let countMismatchRejected = false;
try { await importLocalMigration(sourceForImport, 'keep-server'); } catch (error) { countMismatchRejected = error instanceof Error && error.message.includes('건수 확인 불일치'); }
if (!countMismatchRejected) throw new Error('import must report server row-count mismatch');
if (writeAttempts !== 0 || !storageData.get(LOCAL_DATA_KEYS.transactions)?.includes('legacy-row-1')) throw new Error('migration must leave local source untouched');
console.log('read-only preview, unauthenticated rejection, owner scope, multi-source conflicts, server preservation, and atomic import payload checks: ok');
