export const BACKUP_FORMAT = 'dalgeul-local-data-backup';
export const BACKUP_VERSION = 1;

export const LOCAL_DATA_KEYS = {
    transactions: 'dalgeul.demo.transactions.v1',
    categories: 'dalgeul.demo.categories.v1',
    monthlyBudgets: 'dalgeul.monthly-budgets.v1',
    categoryBudgets: 'dalgeul.category-budgets.v1',
    fixedExpenses: 'dalgeul.fixed-expenses.v1',
    fontSize: 'dalgeul.ui.font-size.v1',
} as const;

type BackupPayload = {
    format: typeof BACKUP_FORMAT;
    version: typeof BACKUP_VERSION;
    createdAt: string;
    data: Partial<Record<keyof typeof LOCAL_DATA_KEYS, string>>;
};

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isMonth = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
const isDate = (value: unknown): value is string => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};
const fail = (label: string): never => { throw new Error(`백업 파일의 ${label} 형식이 올바르지 않습니다. 기존 데이터는 변경하지 않았습니다.`); };

const validateTransactions = (raw: string): void => {
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { fail('거래 데이터'); }
    const records = Array.isArray(parsed) ? parsed : isRecord(parsed) && parsed.version === 2 && Array.isArray(parsed.transactions) ? parsed.transactions : fail('거래 데이터');
    records.forEach((value, index) => {
        if (!isRecord(value) || !isDate(value.date) || (value.kind !== 'income' && value.kind !== 'expense') || typeof value.amount !== 'number' || !Number.isSafeInteger(value.amount) || value.amount <= 0 || typeof value.category !== 'string' || !value.category.trim()) fail(`거래 ${index + 1}번`);
        if (value.id !== undefined && (typeof value.id !== 'string' || !value.id.trim())) fail(`거래 ${index + 1}번 식별자`);
        if (value.user_id !== undefined && typeof value.user_id !== 'string') fail(`거래 ${index + 1}번 사용자 식별자`);
        if (value.memo !== undefined && typeof value.memo !== 'string') fail(`거래 ${index + 1}번 메모`);
        if (value.payment_method !== undefined && typeof value.payment_method !== 'string') fail(`거래 ${index + 1}번 결제 수단`);
        if (value.created_at !== undefined && (typeof value.created_at !== 'string' || Number.isNaN(Date.parse(value.created_at)))) fail(`거래 ${index + 1}번 생성일`);
        if (value.updated_at !== undefined && (typeof value.updated_at !== 'string' || Number.isNaN(Date.parse(value.updated_at)))) fail(`거래 ${index + 1}번 수정일`);
    });
};

const validateMonthlyBudgets = (raw: string): void => {
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { fail('월 예산'); }
    if (!isRecord(parsed) || parsed.version !== 1 || !isRecord(parsed.budgets)) fail('월 예산');
    const budgets = (parsed as { budgets: Record<string, unknown> }).budgets;
    for (const [month, amount] of Object.entries(budgets)) if (!isMonth(month) || typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 0) fail('월 예산 항목');
};

const validateCategoryBudgets = (raw: string): void => {
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { fail('카테고리 예산'); }
    if (!isRecord(parsed) || parsed.version !== 1 || !isRecord(parsed.budgets)) fail('카테고리 예산');
    const budgets = (parsed as { budgets: Record<string, unknown> }).budgets;
    for (const [month, monthBudgets] of Object.entries(budgets)) {
        if (!isMonth(month) || !isRecord(monthBudgets)) fail('카테고리 예산 월');
        for (const [category, amount] of Object.entries(monthBudgets as Record<string, unknown>)) if (!category.trim() || typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 0) fail('카테고리 예산 항목');
    }
};

const validateFixedExpenses = (raw: string): void => {
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { fail('정기 거래'); }
    if (!isRecord(parsed) || parsed.version !== 1 || !Array.isArray(parsed.items) || !Array.isArray(parsed.generations)) fail('정기 거래');
    const envelope = parsed as { items: unknown[]; generations: unknown[] };
    envelope.items.forEach((item, index) => {
        if (!isRecord(item) || typeof item.id !== 'string' || !item.id || typeof item.name !== 'string' || !item.name.trim() || typeof item.amount !== 'number' || !Number.isSafeInteger(item.amount) || item.amount <= 0 || typeof item.category !== 'string' || !item.category.trim() || typeof item.payment_method !== 'string' || !item.payment_method.trim() || typeof item.due_day !== 'number' || !Number.isInteger(item.due_day) || item.due_day < 1 || item.due_day > 31 || typeof item.memo !== 'string' || typeof item.active !== 'boolean' || (item.created_at !== undefined && (typeof item.created_at !== 'string' || Number.isNaN(Date.parse(item.created_at)))) || (item.updated_at !== undefined && (typeof item.updated_at !== 'string' || Number.isNaN(Date.parse(item.updated_at)))) || (item.type !== undefined && !['expense', 'income', 'saving'].includes(String(item.type))) || (item.recurrence !== undefined && !['weekly', 'monthly', 'yearly'].includes(String(item.recurrence))) || (item.start_date !== undefined && !isDate(item.start_date)) || (item.due_month !== undefined && (typeof item.due_month !== 'number' || !Number.isInteger(item.due_month) || item.due_month < 1 || item.due_month > 12))) fail(`정기 거래 ${index + 1}번`);
    });
    envelope.generations.forEach((entry, index) => {
        if (!isRecord(entry) || !isMonth(entry.month) || typeof entry.fixed_expense_id !== 'string' || !entry.fixed_expense_id || typeof entry.transaction_id !== 'string' || !entry.transaction_id || (entry.status !== 'pending' && entry.status !== 'completed') || !isRecord(entry.snapshot) || typeof entry.snapshot.name !== 'string' || !isDate(entry.snapshot.date) || typeof entry.snapshot.amount !== 'number' || !Number.isSafeInteger(entry.snapshot.amount) || entry.snapshot.amount <= 0 || typeof entry.snapshot.category !== 'string' || typeof entry.snapshot.payment_method !== 'string' || typeof entry.snapshot.memo !== 'string' || (entry.snapshot.kind !== undefined && entry.snapshot.kind !== 'income' && entry.snapshot.kind !== 'expense') || (entry.occurrence_date !== undefined && !isDate(entry.occurrence_date))) fail(`정기 거래 생성 기록 ${index + 1}번`);
    });
    const generationKeys = envelope.generations.map((entry) => {
        const generation = entry as Record<string, unknown>;
        const snapshot = generation.snapshot as Record<string, unknown>;
        return `${generation.month}:${generation.fixed_expense_id}:${generation.occurrence_date || snapshot.date}`;
    });
    if (new Set(generationKeys).size !== generationKeys.length) fail('중복된 정기 거래 생성 기록');
};

const validateCategories = (raw: string): void => {
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { fail('사용자 항목'); }
    if (!Array.isArray(parsed) || parsed.some((item) => !isRecord(item) || typeof item.name !== 'string' || !item.name.trim() || (item.kind !== 'income' && item.kind !== 'expense') || (item.id !== undefined && typeof item.id !== 'string'))) fail('사용자 항목');
};

export const parseLocalBackup = (input: unknown): BackupPayload => {
    if (!isRecord(input) || input.format !== BACKUP_FORMAT || input.version !== BACKUP_VERSION || typeof input.createdAt !== 'string' || Number.isNaN(Date.parse(input.createdAt)) || !isRecord(input.data)) fail('백업');
    const backupInput = input as { format: typeof BACKUP_FORMAT; version: typeof BACKUP_VERSION; createdAt: string; data: Record<string, unknown> };
    const data: BackupPayload['data'] = {};
    const values = backupInput.data;
    const validators: Partial<Record<keyof typeof LOCAL_DATA_KEYS, (raw: string) => void>> = {
        transactions: validateTransactions,
        categories: validateCategories,
        monthlyBudgets: validateMonthlyBudgets,
        categoryBudgets: validateCategoryBudgets,
        fixedExpenses: validateFixedExpenses,
        fontSize: (raw) => { if (!/^[0-3]$/.test(raw)) fail('글자 크기'); },
    };
    for (const key of Object.keys(LOCAL_DATA_KEYS) as Array<keyof typeof LOCAL_DATA_KEYS>) {
        const raw = values[key];
        if (raw === undefined) continue;
        if (typeof raw !== 'string') fail(`${key} 백업 데이터`);
        const serialized = raw as string;
        validators[key]!(serialized);
        data[key] = serialized;
    }
    if (Object.keys(values).some((key) => !(key in LOCAL_DATA_KEYS))) fail('알 수 없는 데이터 항목');
    return { format: BACKUP_FORMAT, version: BACKUP_VERSION, createdAt: backupInput.createdAt, data };
};

export const createLocalBackup = (storage: Pick<Storage, 'getItem'> = localStorage): BackupPayload => {
    const data: BackupPayload['data'] = {};
    for (const [key, storageKey] of Object.entries(LOCAL_DATA_KEYS) as Array<[keyof typeof LOCAL_DATA_KEYS, string]>) {
        const raw = storage.getItem(storageKey);
        if (raw !== null) data[key] = raw;
    }
    return { format: BACKUP_FORMAT, version: BACKUP_VERSION, createdAt: new Date().toISOString(), data };
};

export const restoreLocalBackup = (input: unknown, storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = localStorage): void => {
    const backup = parseLocalBackup(input);
    const changes = (Object.entries(LOCAL_DATA_KEYS) as Array<[keyof typeof LOCAL_DATA_KEYS, string]>).map(([key, storageKey]) => ({ storageKey, next: backup.data[key] ?? null, previous: storage.getItem(storageKey) }));
    const changed: typeof changes = [];
    try {
        for (const change of changes) {
            if (change.next === null) storage.removeItem(change.storageKey);
            else storage.setItem(change.storageKey, change.next);
            changed.push(change);
        }
    } catch {
        for (const change of changed.reverse()) {
            try {
                if (change.previous === null) storage.removeItem(change.storageKey);
                else storage.setItem(change.storageKey, change.previous);
            } catch { /* 기존 저장 값을 가능한 한 복구합니다. */ }
        }
        throw new Error('백업 복원 중 브라우저 저장소 오류가 발생했습니다. 기존 저장값 복구를 시도했습니다.');
    }
};
