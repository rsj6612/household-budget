import { supabase } from './supabase';
import { createLocalBackup, parseLocalBackup } from './localDataBackup';
import type { FixedExpense } from './fixedExpenseRepository';

let supabaseOverride: typeof supabase = supabase;
const activeSupabase = () => supabaseOverride;
export const syncRepositoryTestSeams = { setClientForTest: (client: unknown) => { supabaseOverride = client as typeof supabase; } };

export type JsonObject = Record<string, unknown>;
export type SyncCategoryBudgetRow = { month: string; category: string; amount: number; revision: number };
export type SyncFixedExpenseGeneration = { month: string; fixed_expense_id: string; transaction_id: string; occurrence_date: string; status: 'pending' | 'completed'; snapshot: JsonObject };
export type LocalSyncData = {
    monthlyBudgets: Array<{ month: string; amount: number }>;
    categoryBudgets: Array<{ month: string; category: string; amount: number }>;
    fixedExpenses: FixedExpense[];
    generations: Array<{ month: string; fixed_expense_id: string; transaction_id: string; occurrence_date: string; status: 'pending' | 'completed'; snapshot: JsonObject }>;
};
export type LocalMigrationPreview = {
    sources: Array<{ name: string; counts: Record<string, number> }>;
    counts: Record<string, number>;
    exactDuplicates: number;
    conflicts: Array<{ domain: string; key: string; incoming: JsonObject; existing: JsonObject; conflictType: 'same-id-different-content' | 'duplicate-key-different-content' }>;
    normalized: LocalSyncData;
};
export type ServerSyncSnapshot = {
    monthlyBudgets: Array<JsonObject>;
    categoryBudgets: Array<JsonObject>;
    fixedExpenses: FixedExpense[];
    generations: SyncFixedExpenseGeneration[];
};
export type MigrationReview = LocalMigrationPreview & {
    server: ServerSyncSnapshot;
    serverConflicts: LocalMigrationPreview['conflicts'];
    exactServerDuplicates: number;
    selected: LocalSyncData;
};
export type ImportConflictPolicy = 'keep-server' | 'use-import';

const requireSupabase = async () => {
    const client = activeSupabase();
    if (!client) throw new Error('Supabase 연결이 설정되지 않았습니다.');
    const { data, error } = await client.auth.getUser();
    if (error || !data.user) throw new Error('로그인 세션이 없거나 만료되었습니다. 다시 로그인해 주세요.');
    return { client, userId: data.user.id };
};
export const accountSyncSecurity = {
    async listOwnRows(table: 'monthly_budgets' | 'category_budgets' | 'fixed_expenses' | 'fixed_expense_generations'): Promise<Array<Record<string, unknown>>> {
        const { client, userId } = await requireSupabase();
        const { data, error } = await client.from(table).select('*').eq('user_id', userId);
        if (error) throw new Error(error.message);
        return (data || []) as Array<Record<string, unknown>>;
    },
};

const assertSafeInteger = (value: unknown, label: string, allowZero = true): number => {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || (allowZero ? value < 0 : value <= 0)) throw new Error(`${label} 금액 형식이 올바르지 않습니다.`);
    return value;
};
const isMonth = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && Number(value.slice(0, 4)) > 0;
const isoDate = (value: string): string => {
    const date = new Date(`${value}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new Error('정기 거래 생성 일자가 올바르지 않습니다.');
    return value;
};

export const monthlyBudgetRepository = {
    async getMonth(month: string): Promise<number | null> {
        if (!isMonth(month)) throw new Error('예산 월 형식이 올바르지 않습니다.');
        const { client, userId } = await requireSupabase();
        const { data, error } = await client.from('monthly_budgets').select('amount').eq('user_id', userId).eq('month', month).maybeSingle();
        if (error) throw new Error(`월 예산을 불러오지 못했습니다. ${error.message}`);
        return data ? assertSafeInteger(Number(data.amount), '월 예산') : null;
    },
    async listAll(): Promise<Array<{ month: string; amount: number; revision: number }>> {
        const { client, userId } = await requireSupabase();
        const { data, error } = await client.from('monthly_budgets').select('month,amount,revision').eq('user_id', userId).order('month');
        if (error) throw new Error(`월 예산을 불러오지 못했습니다. ${error.message}`);
        return (data || []).map((row) => ({ month: row.month, amount: assertSafeInteger(Number(row.amount), '월 예산'), revision: row.revision }));
    },
    async setMonth(month: string, amount: number): Promise<void> {
        if (!isMonth(month)) throw new Error('예산 월 형식이 올바르지 않습니다.');
        assertSafeInteger(amount, '월 예산');
        const { client, userId } = await requireSupabase();
        const { data: existing, error: readError } = await client.from('monthly_budgets').select('revision').eq('user_id', userId).eq('month', month).maybeSingle();
        if (readError) throw new Error(`월 예산을 확인하지 못했습니다. ${readError.message}`);
        if (existing) {
            const { data, error } = await client.from('monthly_budgets').update({ amount, revision: existing.revision + 1, updated_at: new Date().toISOString() }).eq('user_id', userId).eq('month', month).eq('revision', existing.revision).select('month').maybeSingle();
            if (error) throw new Error(`월 예산을 저장하지 못했습니다. ${error.message}`);
            if (!data) throw new Error('다른 기기에서 월 예산이 수정되었습니다. 새로고침해 최신값을 확인한 뒤 다시 저장해 주세요.');
        } else {
            const { error } = await client.from('monthly_budgets').insert({ user_id: userId, month, amount });
            if (error) throw new Error(error.code === '23505' ? '다른 기기에서 월 예산이 먼저 추가되었습니다. 새로고침한 뒤 확인해 주세요.' : `월 예산을 저장하지 못했습니다. ${error.message}`);
        }
    },
    async deleteMonth(month: string): Promise<void> {
        const { client, userId } = await requireSupabase();
        const { error } = await client.from('monthly_budgets').delete().eq('user_id', userId).eq('month', month);
        if (error) throw new Error(`월 예산을 삭제하지 못했습니다. ${error.message}`);
    },
};

export const categoryBudgetSyncRepository = {
    async getMonth(month: string): Promise<Record<string, number>> {
        const { client, userId } = await requireSupabase();
        const { data, error } = await client.from('category_budgets').select('category,amount').eq('user_id', userId).eq('month', month);
        if (error) throw new Error(`카테고리 예산을 불러오지 못했습니다. ${error.message}`);
        return Object.fromEntries((data || []).map((row) => [row.category, assertSafeInteger(Number(row.amount), '카테고리 예산')]));
    },
    async listAll(): Promise<SyncCategoryBudgetRow[]> {
        const { client, userId } = await requireSupabase();
        const { data, error } = await client.from('category_budgets').select('month,category,amount,revision').eq('user_id', userId).order('month').order('category');
        if (error) throw new Error(`카테고리 예산을 불러오지 못했습니다. ${error.message}`);
        return (data || []).map((row) => ({ ...row, amount: assertSafeInteger(Number(row.amount), '카테고리 예산') }));
    },
    async setCategory(month: string, category: string, amount: number): Promise<void> {
        if (!isMonth(month) || !category.trim() || category.length > 24) throw new Error('월 또는 카테고리 값이 올바르지 않습니다.');
        assertSafeInteger(amount, '카테고리 예산');
        const { client, userId } = await requireSupabase();
        const { data: existing, error: readError } = await client.from('category_budgets').select('revision').eq('user_id', userId).eq('month', month).eq('category', category).maybeSingle();
        if (readError) throw new Error(`카테고리 예산을 확인하지 못했습니다. ${readError.message}`);
        if (existing) {
            const { data, error } = await client.from('category_budgets').update({ amount, revision: existing.revision + 1, updated_at: new Date().toISOString() }).eq('user_id', userId).eq('month', month).eq('category', category).eq('revision', existing.revision).select('category').maybeSingle();
            if (error) throw new Error(`카테고리 예산을 저장하지 못했습니다. ${error.message}`);
            if (!data) throw new Error('다른 기기에서 이 카테고리 예산이 수정되었습니다. 새로고침 후 다시 시도해 주세요.');
        } else {
            const { error } = await client.from('category_budgets').insert({ user_id: userId, month, category, amount });
            if (error) throw new Error(error.code === '23505' ? '다른 기기에서 이 카테고리 예산이 먼저 추가되었습니다. 새로고침해 확인해 주세요.' : `카테고리 예산을 저장하지 못했습니다. ${error.message}`);
        }
    },
    async deleteCategory(month: string, category: string): Promise<void> {
        const { client, userId } = await requireSupabase();
        const { error } = await client.from('category_budgets').delete().eq('user_id', userId).eq('month', month).eq('category', category);
        if (error) throw new Error(`카테고리 예산을 삭제하지 못했습니다. ${error.message}`);
    },
};

export const recurringSyncRepository = {
    async list(): Promise<FixedExpense[]> {
        const { client, userId } = await requireSupabase();
        const { data, error } = await client.from('fixed_expenses').select('id,user_id,name,amount,category,payment_method,due_day,memo,active,type,recurrence,start_date,due_month,created_at,updated_at,revision').eq('user_id', userId).order('created_at');
        if (error) throw new Error(`정기 거래를 불러오지 못했습니다. ${error.message}`);
        return (data || []).map((row) => ({ ...row, amount: assertSafeInteger(Number(row.amount), '정기 거래', false) })) as FixedExpense[];
    },
    async listGenerations(month?: string): Promise<SyncFixedExpenseGeneration[]> {
        const { client, userId } = await requireSupabase();
        let query = client.from('fixed_expense_generations').select('month,fixed_expense_id,transaction_id,occurrence_date,status,snapshot').eq('user_id', userId).order('occurrence_date');
        if (month) query = query.eq('month', month);
        const { data, error } = await query;
        if (error) throw new Error(`정기 생성 상태를 불러오지 못했습니다. ${error.message}`);
        return (data || []) as SyncFixedExpenseGeneration[];
    },
    async create(input: Omit<FixedExpense, 'id' | 'created_at' | 'updated_at'>): Promise<FixedExpense> {
        const { client, userId } = await requireSupabase();
        const { data, error } = await client.from('fixed_expenses').insert({ ...input, user_id: userId }).select('id,name,amount,category,payment_method,due_day,memo,active,type,recurrence,start_date,due_month,created_at,updated_at,revision').single();
        if (error) throw new Error(`정기 거래를 저장하지 못했습니다. ${error.message}`);
        return { ...data, amount: Number(data.amount) } as FixedExpense;
    },
    async update(id: string, input: Omit<FixedExpense, 'id' | 'created_at' | 'updated_at'>): Promise<FixedExpense> {
        const { client, userId } = await requireSupabase();
        const { data: current, error: readError } = await client.from('fixed_expenses').select('revision').eq('user_id', userId).eq('id', id).single();
        if (readError) throw new Error(`정기 거래를 불러오지 못했습니다. ${readError.message}`);
        const { data, error } = await client.from('fixed_expenses').update({ ...input, revision: current.revision + 1, updated_at: new Date().toISOString() }).eq('user_id', userId).eq('id', id).eq('revision', current.revision).select('id,name,amount,category,payment_method,due_day,memo,active,type,recurrence,start_date,due_month,created_at,updated_at,revision').maybeSingle();
        if (error) throw new Error(`정기 거래를 수정하지 못했습니다. ${error.message}`);
        if (!data) throw new Error('다른 기기에서 정기 항목을 수정했습니다. 새로고침 후 다시 시도해 주세요.');
        return { ...data, amount: Number(data.amount) } as FixedExpense;
    },
    async delete(id: string): Promise<void> {
        const { client, userId } = await requireSupabase();
        const { error } = await client.from('fixed_expenses').delete().eq('user_id', userId).eq('id', id);
        if (error) throw new Error(`정기 거래를 삭제하지 못했습니다. ${error.message}`);
    },
    async generationStatus(month: string, id: string, occurrenceDate: string): Promise<SyncFixedExpenseGeneration | null> {
        const { client, userId } = await requireSupabase();
        const { data, error } = await client.from('fixed_expense_generations').select('month,fixed_expense_id,transaction_id,occurrence_date,status,snapshot').eq('user_id', userId).eq('fixed_expense_id', id).eq('month', month).eq('occurrence_date', occurrenceDate).maybeSingle();
        if (error) throw new Error(`정기 거래 생성 상태를 불러오지 못했습니다. ${error.message}`);
        return data as SyncFixedExpenseGeneration | null;
    },
    async reserveGeneration(month: string, id: string, snapshot: JsonObject, occurrenceDate: string, transactionId: string): Promise<SyncFixedExpenseGeneration> {
        const { client, userId } = await requireSupabase();
        const row = { user_id: userId, fixed_expense_id: id, month, occurrence_date: isoDate(occurrenceDate), transaction_id: transactionId, status: 'pending', snapshot };
        const { data, error } = await client.from('fixed_expense_generations').upsert(row, { onConflict: 'user_id,fixed_expense_id,occurrence_date', ignoreDuplicates: true }).select('month,fixed_expense_id,transaction_id,occurrence_date,status,snapshot').maybeSingle();
        if (error) throw new Error(`정기 거래 생성을 예약하지 못했습니다. ${error.message}`);
        if (data) return data as SyncFixedExpenseGeneration;
        const existing = await this.generationStatus(month, id, occurrenceDate);
        if (!existing) throw new Error('정기 거래 예약 결과를 확인하지 못했습니다.');
        return existing;
    },
    async markGenerated(month: string, id: string, transactionId: string, occurrenceDate: string): Promise<void> {
        const { client, userId } = await requireSupabase();
        const { data, error } = await client.from('fixed_expense_generations').update({ status: 'completed', updated_at: new Date().toISOString() }).eq('user_id', userId).eq('month', month).eq('fixed_expense_id', id).eq('occurrence_date', occurrenceDate).eq('transaction_id', transactionId).select('transaction_id').maybeSingle();
        if (error) throw new Error(`정기 거래 생성 상태를 저장하지 못했습니다. ${error.message}`);
        if (!data) throw new Error('완료 처리할 정기 거래 예약을 찾지 못했습니다. 최신 상태를 다시 불러와 주세요.');
    },
};

const parseStoredJson = (raw: string | undefined): unknown => raw ? JSON.parse(raw) : null;
export const previewAccountBackup = async (): Promise<Record<string, unknown>> => {
    const { client } = await requireSupabase();
    const { data, error } = await client.rpc('export_dalgeul_account_data');
    if (error) throw new Error(`계정 백업을 내보내지 못했습니다. ${error.message}`);
    if (!data || typeof data !== 'object') throw new Error('서버 백업 응답 형식이 올바르지 않습니다.');
    return data as Record<string, unknown>;
};
const normalizeLocalBackup = (backupInput: unknown): LocalSyncData => {
    const parsedInput = backupInput as { format?: unknown; version?: unknown; createdAt?: unknown; data?: Record<string, unknown> };
    if (!parsedInput || typeof parsedInput !== 'object' || !parsedInput.data || typeof parsedInput.data !== 'object') throw new Error('백업 파일 형식이 올바르지 않습니다.');
    const aliases: Record<string, string> = { transactions: 'transactions', categories: 'categories', monthlyBudgets: 'monthlyBudgets', categoryBudgets: 'categoryBudgets', fixedExpenses: 'fixedExpenses', fontSize: 'fontSize', 'dalgeul.monthly-budgets.v1': 'monthlyBudgets', 'dalgeul.category-budgets.v1': 'categoryBudgets', 'dalgeul.fixed-expenses.v1': 'fixedExpenses' };
    const canonical: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(parsedInput.data)) {
        const name = aliases[key];
        if (!name) throw new Error(`백업의 알 수 없는 데이터 항목: ${key}`);
        canonical[name] = value;
    }
    const data = parseLocalBackup({ ...parsedInput, data: canonical }).data;
    const monthly = parseStoredJson(data.monthlyBudgets) as { budgets?: Record<string, number> } | null;
    const category = parseStoredJson(data.categoryBudgets) as { budgets?: Record<string, Record<string, number>> } | null;
    const fixed = parseStoredJson(data.fixedExpenses) as { items?: FixedExpense[]; generations?: Array<{ month: string; fixed_expense_id: string; transaction_id: string; occurrence_date?: string; status: 'pending' | 'completed'; snapshot: JsonObject & { date: string } }> } | null;
    return {
        monthlyBudgets: Object.entries(monthly?.budgets || {}).map(([month, amount]) => ({ month, amount: assertSafeInteger(amount, '월 예산') })),
        categoryBudgets: Object.entries(category?.budgets || {}).flatMap(([month, rows]) => Object.entries(rows).map(([name, amount]) => ({ month, category: name, amount: assertSafeInteger(amount, '카테고리 예산') }))),
        fixedExpenses: (fixed?.items || []).map((item) => ({ ...item })),
        generations: (fixed?.generations || []).map((row) => ({ ...row, occurrence_date: isoDate(row.occurrence_date || row.snapshot.date) })),
    };
};
const syncDomains = ['monthlyBudgets', 'categoryBudgets', 'fixedExpenses', 'generations'] as const;
const syncKey = (domain: typeof syncDomains[number], row: JsonObject): string => {
    if (domain === 'monthlyBudgets') return String(row.month);
    if (domain === 'categoryBudgets') return `${row.month}:${row.category}`;
    if (domain === 'fixedExpenses') return String(row.id);
    return `${row.fixed_expense_id}:${row.occurrence_date}`;
};
const sourceRows = (data: LocalSyncData, domain: typeof syncDomains[number]): JsonObject[] => data[domain] as unknown as JsonObject[];
const mergeLocalSources = (sources: Array<{ name: string; data: LocalSyncData }>) => {
    const accepted = Object.fromEntries(syncDomains.map((domain) => [domain, [] as JsonObject[]])) as Record<typeof syncDomains[number], JsonObject[]>;
    const byKey = Object.fromEntries(syncDomains.map((domain) => [domain, new Map<string, JsonObject>()])) as Record<typeof syncDomains[number], Map<string, JsonObject>>;
    const conflicts: LocalMigrationPreview['conflicts'] = [];
    let exactDuplicates = 0;
    for (const source of sources) for (const domain of syncDomains) for (const row of sourceRows(source.data, domain)) {
        const key = syncKey(domain, row);
        const previous = byKey[domain].get(key);
        if (!previous) { byKey[domain].set(key, row); accepted[domain].push(row); continue; }
        if (comparable(domain, previous) === comparable(domain, row)) exactDuplicates += 1;
        else {
            const conflict = conflicts.find((item) => item.domain === domain && item.key === key);
            if (conflict) conflict.incoming = row;
            else conflicts.push({ domain, key, incoming: row, existing: previous, conflictType: domain === 'fixedExpenses' ? 'same-id-different-content' : 'duplicate-key-different-content' });
        }
    }
    const counts = Object.fromEntries(syncDomains.map((domain) => [domain, accepted[domain].length]));
    return { accepted, conflicts, exactDuplicates, counts };
};
export const previewLocalMigration = (storage: Pick<Storage, 'getItem'> = localStorage, backupFiles: Array<{ name: string; value: unknown }> = []): LocalMigrationPreview => {
    const rawCurrentBackup = createLocalBackup({ getItem: (key) => storage.getItem(key) });
    const currentData = {
        monthlyBudgets: Object.entries((parseStoredJson(rawCurrentBackup.data.monthlyBudgets) as { budgets?: Record<string, number> } | null)?.budgets || {}).map(([month, amount]) => ({ month, amount: assertSafeInteger(amount, '월 예산') })),
        categoryBudgets: Object.entries((parseStoredJson(rawCurrentBackup.data.categoryBudgets) as { budgets?: Record<string, Record<string, number>> } | null)?.budgets || {}).flatMap(([month, rows]) => Object.entries(rows).map(([category, amount]) => ({ month, category, amount: assertSafeInteger(amount, '카테고리 예산') }))),
        fixedExpenses: (parseStoredJson(rawCurrentBackup.data.fixedExpenses) as { items?: FixedExpense[] } | null)?.items || [],
        generations: ((parseStoredJson(rawCurrentBackup.data.fixedExpenses) as { generations?: Array<{ month: string; fixed_expense_id: string; transaction_id: string; occurrence_date?: string; status: 'pending' | 'completed'; snapshot: JsonObject & { date: string } }> } | null)?.generations || []).map((row) => ({ ...row, occurrence_date: isoDate(row.occurrence_date || row.snapshot.date) })),
    };
    const sources = [{ name: '이 브라우저', data: currentData }, ...backupFiles.map((file) => ({ name: file.name, data: normalizeLocalBackup(file.value) }))];
    const merged = mergeLocalSources(sources);
    const normalized = Object.fromEntries(syncDomains.map((domain) => [domain, merged.accepted[domain]])) as unknown as LocalSyncData;
    const sourceCounts = sources.map((source) => ({ name: source.name, counts: Object.fromEntries(syncDomains.map((domain) => [domain, source.data[domain].length])) }));
    return { sources: sourceCounts, counts: merged.counts, exactDuplicates: merged.exactDuplicates, conflicts: merged.conflicts, normalized };
};
export const previewBackupFiles = (backupFiles: Array<{ name: string; value: unknown }>, storage: Pick<Storage, 'getItem'> = localStorage): LocalMigrationPreview => previewLocalMigration(storage, backupFiles);
const comparable = (domain: typeof syncDomains[number], row: JsonObject): string => {
    const fields: Record<typeof syncDomains[number], string[]> = {
        monthlyBudgets: ['month', 'amount'],
        categoryBudgets: ['month', 'category', 'amount'],
        fixedExpenses: ['id', 'name', 'amount', 'category', 'payment_method', 'due_day', 'memo', 'active', 'type', 'recurrence', 'start_date', 'due_month'],
        generations: ['month', 'fixed_expense_id', 'transaction_id', 'occurrence_date', 'status', 'snapshot'],
    };
    return JSON.stringify(Object.fromEntries(fields[domain].map((field) => [field, row[field] ?? null])));
};
export const buildMigrationReview = (local: LocalMigrationPreview, server: ServerSyncSnapshot): MigrationReview => {
    const serverData: LocalSyncData = {
        monthlyBudgets: server.monthlyBudgets as LocalSyncData['monthlyBudgets'],
        categoryBudgets: server.categoryBudgets as LocalSyncData['categoryBudgets'],
        fixedExpenses: server.fixedExpenses,
        generations: server.generations,
    };
    const serverConflicts: LocalMigrationPreview['conflicts'] = [];
    let exactServerDuplicates = 0;
    for (const domain of syncDomains) {
        const serverByKey = new Map(sourceRows(serverData, domain).map((row) => [syncKey(domain, row), row]));
        for (const incoming of sourceRows(local.normalized, domain)) {
            const key = syncKey(domain, incoming);
            const existing = serverByKey.get(key);
            if (!existing) continue;
            if (comparable(domain, existing) === comparable(domain, incoming)) exactServerDuplicates += 1;
            else {
                const conflict = serverConflicts.find((item) => item.domain === domain && item.key === key);
                if (conflict) conflict.incoming = incoming;
                else serverConflicts.push({ domain, key, incoming, existing, conflictType: domain === 'fixedExpenses' ? 'same-id-different-content' : 'duplicate-key-different-content' });
            }
        }
    }
    return { ...local, server, serverConflicts, exactServerDuplicates, selected: local.normalized };
};

export const applyImportConflictPolicy = (review: MigrationReview, policy: ImportConflictPolicy): LocalSyncData => {
    const output: Record<string, JsonObject[]> = Object.fromEntries(syncDomains.map((domain) => [domain, [...review.normalized[domain]] as unknown as JsonObject[]]));
    const serverKeys = Object.fromEntries(syncDomains.map((domain) => [domain, new Set(review.server[domain].map((row) => syncKey(domain, row as unknown as JsonObject)))])) as Record<typeof syncDomains[number], Set<string>>;
    for (const domain of syncDomains) {
        const rows = output[domain] as unknown as JsonObject[];
        const exactKeys = new Set<string>();
        for (const row of rows) {
            const key = syncKey(domain, row);
            if (!serverKeys[domain].has(key)) continue;
            const serverRow = (review.server[domain] as unknown as JsonObject[]).find((item) => syncKey(domain, item) === key);
            if (serverRow && comparable(domain, serverRow) === comparable(domain, row)) exactKeys.add(key);
        }
        output[domain] = rows.filter((row) => !exactKeys.has(syncKey(domain, row)));
    }
    if (policy === 'keep-server') {
        const fixedIdsToKeepServer = new Set(review.serverConflicts.filter((conflict) => conflict.domain === 'fixedExpenses').map((conflict) => conflict.key));
        for (const conflict of review.serverConflicts) {
            const domain = conflict.domain as typeof syncDomains[number];
            output[domain] = output[domain].filter((row) => syncKey(domain, row) !== conflict.key);
        }
        output.generations = (output.generations as Array<LocalSyncData['generations'][number]>).filter((generation) => !fixedIdsToKeepServer.has(generation.fixed_expense_id));
    }
    for (const conflict of review.conflicts) {
        const domain = conflict.domain as typeof syncDomains[number];
        if (policy === 'keep-server') continue;
        const rows = output[domain] as unknown as JsonObject[];
        const index = rows.findIndex((row) => syncKey(domain, row) === conflict.key);
        if (index >= 0) rows[index] = conflict.incoming;
    }
    return output as unknown as LocalSyncData;
};

export const loadServerSyncSnapshot = async (): Promise<ServerSyncSnapshot> => {
    await requireSupabase();
    const [monthlyBudgets, categoryBudgets, fixedExpenses, generations] = await Promise.all([
        monthlyBudgetRepository.listAll(), categoryBudgetSyncRepository.listAll(), recurringSyncRepository.list(), recurringSyncRepository.listGenerations(),
    ]);
    return { monthlyBudgets, categoryBudgets, fixedExpenses, generations };
};

export const loadLocalSyncSnapshot = async (): Promise<ServerSyncSnapshot> => {
    const { localBudgetRepository } = await import('./budgetRepository');
    const { localCategoryBudgetRepository } = await import('./categoryBudgetRepository');
    const { localFixedExpenseRepository } = await import('./fixedExpenseRepository');
    const [monthlyBudgets, categoryBudgets, recurring] = [
        localBudgetRepository.listAll(), localCategoryBudgetRepository.listAll(), localFixedExpenseRepository.loadAll(),
    ];
    return { monthlyBudgets, categoryBudgets, fixedExpenses: recurring.items, generations: recurring.generations as SyncFixedExpenseGeneration[] };
};

export const importLocalMigration = async (source: LocalSyncData, policy: ImportConflictPolicy): Promise<void> => {
    const { client, userId } = await requireSupabase();
    const current = await loadServerSyncSnapshot();
    const currentReview = buildMigrationReview({ sources: [], counts: { monthlyBudgets: source.monthlyBudgets.length, categoryBudgets: source.categoryBudgets.length, fixedExpenses: source.fixedExpenses.length, generations: source.generations.length }, exactDuplicates: 0, conflicts: [], normalized: source }, current);
    if (currentReview.serverConflicts.length) throw new Error('미리보기 이후 서버 값이 달라졌습니다. 데이터 쓰기 전 새 미리보기를 실행해 주세요.');
    const idMap = new Map<string, string>();
    const ensureUuid = async (value: unknown, namespace: 'transaction' | 'fixed'): Promise<string> => {
        const sourceId = String(value ?? '');
        const mapKey = `${namespace}:${sourceId}`;
        const mapped = idMap.get(mapKey);
        if (mapped) return mapped;
        if (typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) { idMap.set(mapKey, value); return value; }
        const seed = new TextEncoder().encode(`dalgeul-import:${userId}:${namespace}:${sourceId}`);
        const digest = await crypto.subtle.digest('SHA-256', seed);
        const bytes = new Uint8Array(digest).slice(0, 16);
        bytes[6] = (bytes[6] & 0x0f) | 0x50; bytes[8] = (bytes[8] & 0x3f) | 0x80;
        const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
        const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
        idMap.set(mapKey, id);
        return id;
    };
    const fixedRows = await Promise.all(source.fixedExpenses.map(async (row, index) => ({ ...row, id: await ensureUuid(row.id, 'fixed'), amount: assertSafeInteger(row.amount, `정기 거래 ${index + 1}`, false) })));
    const generationRows = await Promise.all(source.generations.map(async (row) => ({
        ...row,
        fixed_expense_id: await ensureUuid(row.fixed_expense_id, 'fixed'),
        transaction_id: await ensureUuid(row.transaction_id, 'transaction'),
        occurrence_date: isoDate(row.occurrence_date),
        snapshot: row.snapshot,
    })));
    const payload = {
        monthlyBudgets: source.monthlyBudgets.map((row) => ({ ...row, amount: assertSafeInteger(row.amount, '월 예산') })),
        categoryBudgets: source.categoryBudgets.map((row) => ({ ...row, amount: assertSafeInteger(row.amount, '카테고리 예산') })),
        fixedExpenses: fixedRows,
        generations: generationRows,
        conflictPolicy: policy,
    };
    const { data, error } = await client.rpc('import_dalgeul_local_data', { p_data: payload });
    if (error) throw new Error(`가져오기에 실패했습니다. 서버와 로컬 원본은 삭제하지 않았습니다. ${error.message}`);
    if (!data || typeof data !== 'object') throw new Error('서버가 가져오기 완료 건수를 반환하지 않았습니다. 서버 상태를 확인하세요.');
    const counts = data as Record<string, unknown>;
    const submitted: Record<string, number> = { monthlyBudgets: payload.monthlyBudgets.length, categoryBudgets: payload.categoryBudgets.length, fixedExpenses: payload.fixedExpenses.length, generations: payload.generations.length };
    for (const [key, maximum] of Object.entries(submitted)) {
        const count = counts[key];
        if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0 || count > maximum) throw new Error(`가져오기 건수 확인 불일치(${key}). 자동 재시도하지 않았습니다. 서버 백업/자료를 확인하세요.`);
    }
};
