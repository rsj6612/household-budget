import { supabase } from './supabase';
import { validateTransactionInput } from './transactionValidation';
export { TRANSACTION_FIELD_LIMITS, validateTransactionInput } from './transactionValidation';

export type TransactionKind = 'income' | 'expense';

export type TransactionRecord = {
    id: string;
    user_id?: string;
    date: string;
    kind: TransactionKind;
    amount: number;
    category: string;
    payment_method: string;
    memo: string;
    created_at: string;
    updated_at: string;
};

export type TransactionInput = Omit<TransactionRecord, 'id' | 'user_id' | 'created_at' | 'updated_at'>;
export type TransactionDateRange = { fromDate: string; toDate: string };
export type TransactionCreateOptions = { idempotencyId?: string };

const STORAGE_KEY = 'dalgeul.demo.transactions.v1';
const STORAGE_VERSION = 2;
type LocalEnvelope = { version: 2; transactions: TransactionRecord[] };

const nowIso = () => new Date().toISOString();
const makeId = () => crypto.randomUUID();

export const isDateOnly = (date: string): boolean => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const parsed = new Date(`${date}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
};

const validateInput = (input: TransactionInput): void => validateTransactionInput(input);

const isTimestamp = (value: unknown): value is string => typeof value === 'string' && !Number.isNaN(Date.parse(value));

const normalizeLegacyRecord = (value: unknown, index: number): TransactionRecord => {
    if (!value || typeof value !== 'object') throw new Error(`기존 거래 ${index + 1}번의 형식이 올바르지 않습니다.`);
    const raw = value as Partial<TransactionRecord>;
    const date = raw.date;
    const kind = raw.kind;
    const amount = raw.amount;
    const category = raw.category;
    const memo = raw.memo ?? '';
    const paymentMethod = raw.payment_method ?? '기타';

    if (typeof date !== 'string' || !isDateOnly(date)) throw new Error(`기존 거래 ${index + 1}번의 날짜가 올바르지 않습니다. 기존 데이터는 보존했습니다.`);
    if (kind !== 'income' && kind !== 'expense') throw new Error(`기존 거래 ${index + 1}번의 수입·지출 구분이 올바르지 않습니다. 기존 데이터는 보존했습니다.`);
    if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount <= 0) throw new Error(`기존 거래 ${index + 1}번의 금액이 올바르지 않습니다. 기존 데이터는 보존했습니다.`);
    if (typeof category !== 'string' || !category.trim()) throw new Error(`기존 거래 ${index + 1}번의 항목이 비어 있습니다. 기존 데이터는 보존했습니다.`);
    if (typeof memo !== 'string' || typeof paymentMethod !== 'string') throw new Error(`기존 거래 ${index + 1}번의 메모 또는 결제 수단 형식이 올바르지 않습니다. 기존 데이터는 보존했습니다.`);

    const createdAt = isTimestamp(raw.created_at) ? raw.created_at : nowIso();
    const updatedAt = isTimestamp(raw.updated_at) ? raw.updated_at : createdAt;
    const record: TransactionRecord = {
        id: typeof raw.id === 'string' && raw.id.trim() ? raw.id : makeId(),
        ...(typeof raw.user_id === 'string' ? { user_id: raw.user_id } : {}),
        date,
        kind,
        amount,
        category: category.trim(),
        payment_method: paymentMethod.trim() || '기타',
        memo,
        created_at: createdAt,
        updated_at: updatedAt,
    };
    validateInput(record);
    return record;
};

const readLocal = (): { records: TransactionRecord[] } => {
    let raw: string | null;
    try {
        raw = localStorage.getItem(STORAGE_KEY);
    } catch {
        throw new Error('브라우저 저장소를 읽을 수 없습니다. 브라우저 저장 설정을 확인해 주세요.');
    }
    if (raw === null) return { records: [] };

    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        throw new Error('저장된 거래 데이터가 손상되어 읽을 수 없습니다. 데이터는 삭제하지 않았습니다.');
    }

    let values: unknown[];
    let needsMigration = false;
    if (Array.isArray(parsed)) {
        values = parsed;
        needsMigration = true;
    } else if (parsed && typeof parsed === 'object') {
        const envelope = parsed as Partial<LocalEnvelope>;
        if (envelope.version !== STORAGE_VERSION || !Array.isArray(envelope.transactions)) {
            throw new Error('저장된 거래 데이터 버전을 이해할 수 없습니다. 데이터는 변경하지 않았습니다.');
        }
        values = envelope.transactions;
    } else {
        throw new Error('저장된 거래 데이터 형식이 올바르지 않습니다. 데이터는 삭제하지 않았습니다.');
    }

    // 전체 레코드를 먼저 검증하고, 기존/불완전한 형식일 때만 변환본을 저장합니다.
    const records = values.map(normalizeLegacyRecord);
    if (!needsMigration) {
        needsMigration = values.some((value, index) => {
            const original = value as Partial<TransactionRecord>;
            const normalized = records[index];
            return original.id !== normalized.id
                || original.user_id !== normalized.user_id
                || original.date !== normalized.date
                || original.kind !== normalized.kind
                || original.amount !== normalized.amount
                || original.category !== normalized.category
                || original.payment_method !== normalized.payment_method
                || original.memo !== normalized.memo
                || original.created_at !== normalized.created_at
                || original.updated_at !== normalized.updated_at;
        });
    }
    if (needsMigration) writeLocal(records);
    return { records };
};

const writeLocal = (records: TransactionRecord[]): void => {
    try {
        const envelope: LocalEnvelope = { version: STORAGE_VERSION, transactions: records };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(envelope));
    } catch {
        throw new Error('거래를 브라우저에 저장하지 못했습니다. 저장 공간이나 브라우저 설정을 확인해 주세요.');
    }
};

const requireUser = async (): Promise<string> => {
    if (!supabase) throw new Error('온라인 저장소가 설정되어 있지 않습니다.');
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw new Error('온라인 거래를 이용하려면 로그인해 주세요.');
    return data.user.id;
};

const onlineList = async (range?: TransactionDateRange): Promise<TransactionRecord[]> => {
    const userId = await requireUser();
    let request = supabase!.from('transactions')
        .select('id,user_id,date,kind,amount,category,payment_method,memo,created_at,updated_at')
        .eq('user_id', userId)
        .order('date')
        .order('created_at');
    if (range) request = request.gte('date', range.fromDate).lte('date', range.toDate);
    const { data, error } = await request;
    if (error) throw new Error(`거래 내역을 불러오지 못했습니다. ${error.message}`);
    return (data || []).map((value, index) => normalizeLegacyRecord(value, index));
};

export const transactionRepository = {
    async list(range?: TransactionDateRange): Promise<TransactionRecord[]> {
        if (supabase) return onlineList(range);
        const { records } = readLocal();
        // 과거 미리보기용 샘플은 계속 저장 데이터로 보존하되 사용자 거래 목록에서는 제외합니다.
        const userRecords = records.filter((item) => !item.id.startsWith('demo-'));
        return range ? userRecords.filter((item) => item.date >= range.fromDate && item.date <= range.toDate) : userRecords;
    },

    async create(input: TransactionInput, options?: TransactionCreateOptions): Promise<TransactionRecord> {
        validateInput(input);
        const id = options?.idempotencyId || makeId();
        if (!supabase) {
            const records = readLocal().records;
            const existing = options?.idempotencyId ? records.find((item) => item.id === id) : undefined;
            if (existing) return existing;
            const timestamp = nowIso();
            const created: TransactionRecord = { ...input, id, created_at: timestamp, updated_at: timestamp };
            writeLocal([...records, created]);
            return created;
        }
        const userId = await requireUser();
        const timestamp = nowIso();
        if (!options?.idempotencyId) {
            const { data, error } = await supabase.from('transactions').insert({
                id, user_id: userId, ...input, created_at: timestamp, updated_at: timestamp,
            }).select('id,user_id,date,kind,amount,category,payment_method,memo,created_at,updated_at').single();
            if (error) throw new Error(`거래를 저장하지 못했습니다. ${error.message}`);
            return normalizeLegacyRecord(data, 0);
        }
        const { data, error } = await supabase.from('transactions').upsert({
            id, user_id: userId, ...input, created_at: timestamp, updated_at: timestamp,
        }, { onConflict: 'id', ignoreDuplicates: true }).select('id,user_id,date,kind,amount,category,payment_method,memo,created_at,updated_at').maybeSingle();
        if (error) throw new Error(`거래를 저장하지 못했습니다. ${error.message}`);
        if (data) return normalizeLegacyRecord(data, 0);
        const { data: existing, error: lookupError } = await supabase.from('transactions')
            .select('id,user_id,date,kind,amount,category,payment_method,memo,created_at,updated_at')
            .eq('id', id).eq('user_id', userId).single();
        if (lookupError || !existing) throw new Error(`거래 저장 결과를 확인하지 못했습니다.${lookupError ? ` ${lookupError.message}` : ''}`);
        return normalizeLegacyRecord(existing, 0);
    },

    async update(id: string, input: TransactionInput): Promise<TransactionRecord> {
        validateInput(input);
        if (!supabase) {
            const records = readLocal().records;
            const existing = records.find((item) => item.id === id);
            if (!existing) throw new Error('수정할 거래를 찾을 수 없습니다.');
            const updated: TransactionRecord = { ...existing, ...input, updated_at: nowIso() };
            writeLocal(records.map((item) => item.id === id ? updated : item));
            return updated;
        }
        const userId = await requireUser();
        const { data, error } = await supabase.from('transactions').update({ ...input, updated_at: nowIso() })
            .eq('id', id).eq('user_id', userId)
            .select('id,user_id,date,kind,amount,category,payment_method,memo,created_at,updated_at').single();
        if (error) throw new Error(`거래를 수정하지 못했습니다. ${error.message}`);
        return normalizeLegacyRecord(data, 0);
    },

    async delete(id: string): Promise<void> {
        if (!supabase) {
            const records = readLocal().records;
            if (!records.some((item) => item.id === id)) throw new Error('삭제할 거래를 찾을 수 없습니다.');
            writeLocal(records.filter((item) => item.id !== id));
            return;
        }
        const userId = await requireUser();
        const { error } = await supabase.from('transactions').delete().eq('id', id).eq('user_id', userId);
        if (error) throw new Error(`거래를 삭제하지 못했습니다. ${error.message}`);
    },
};
