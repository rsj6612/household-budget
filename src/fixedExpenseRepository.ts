import { recurringSyncRepository } from './syncRepositories';
import { supabase } from './supabase';

const STORAGE_KEY = 'dalgeul.fixed-expenses.v1';
const STORAGE_VERSION = 1;
export type RecurringType = 'expense' | 'income' | 'saving';
export type Recurrence = 'weekly' | 'monthly' | 'yearly';
export type FixedExpense = {
    id: string; name: string; amount: number; category: string; payment_method: string; due_day: number; memo: string; active: boolean;
    created_at: string; updated_at: string; type?: RecurringType; recurrence?: Recurrence; start_date?: string; due_month?: number; revision?: number;
};
export type FixedExpenseInput = Omit<FixedExpense, 'id' | 'created_at' | 'updated_at' | 'revision'>;
export type FixedExpenseTransactionSnapshot = { name: string; date: string; amount: number; category: string; payment_method: string; memo: string; kind?: 'income' | 'expense' };
export type FixedExpenseGeneration = { month: string; fixed_expense_id: string; transaction_id: string; status: 'pending' | 'completed'; snapshot: FixedExpenseTransactionSnapshot; occurrence_date?: string };
type Envelope = { version: 1; items: FixedExpense[]; generations: FixedExpenseGeneration[] };
const nowIso = () => new Date().toISOString();
const makeId = () => crypto.randomUUID();
const validMonth = (month: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(month) && Number(month.slice(0, 4)) > 0;
const validDate = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(`${date}T00:00:00Z`)) && new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date;
const makeTransactionId = async (month: string, id: string, occurrenceDate?: string) => {
    const seed = occurrenceDate ? `dalgeul-recurring:${month}:${id}:${occurrenceDate}` : `dalgeul-fixed-expense:${month}:${id}`;
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(seed)));
    const bytes = Array.from(digest.slice(0, 16)); bytes[6] = (bytes[6] & 0x0f) | 0x50; bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = bytes.map((byte) => byte.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};
const normalizeItem = (value: unknown, index: number): FixedExpense => {
    if (!value || typeof value !== 'object') throw new Error(`정기 항목 ${index + 1}번 데이터가 올바르지 않습니다.`);
    const item = value as Partial<FixedExpense>;
    const normalized: FixedExpense = { ...(item as FixedExpense), type: item.type || 'expense', recurrence: item.recurrence || 'monthly', start_date: item.start_date || `${new Date(item.created_at || Date.now()).toISOString().slice(0, 7)}-01`, due_month: item.due_month || Number((item.start_date || '').slice(5, 7)) || 1 };
    if (typeof normalized.name !== 'string' || !normalized.name.trim() || !Number.isSafeInteger(normalized.amount) || normalized.amount <= 0 || typeof normalized.category !== 'string' || !normalized.category.trim() || typeof normalized.payment_method !== 'string' || !normalized.payment_method.trim() || !Number.isInteger(normalized.due_day) || normalized.due_day < 1 || normalized.due_day > 31 || typeof normalized.memo !== 'string' || typeof normalized.active !== 'boolean' || !['expense', 'income', 'saving'].includes(normalized.type!) || !['weekly', 'monthly', 'yearly'].includes(normalized.recurrence!) || !validDate(normalized.start_date!) || !Number.isInteger(normalized.due_month) || normalized.due_month! < 1 || normalized.due_month! > 12 || typeof normalized.id !== 'string' || !normalized.id || Number.isNaN(Date.parse(normalized.created_at || '')) || Number.isNaN(Date.parse(normalized.updated_at || ''))) throw new Error(`정기 항목 ${index + 1}번의 값이 올바르지 않습니다. 기존 데이터는 변경하지 않았습니다.`);
    return normalized;
};
const readLocal = (): Envelope => {
    let raw: string | null;
    try { raw = localStorage.getItem(STORAGE_KEY); } catch { throw new Error('정기 거래 저장소를 읽지 못했습니다.'); }
    if (raw === null) return { version: 1, items: [], generations: [] };
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { throw new Error('저장된 정기 거래 데이터가 손상되었습니다. 기존 데이터는 보존했습니다.'); }
    if (!parsed || typeof parsed !== 'object') throw new Error('저장된 정기 거래 데이터 형식이 올바르지 않습니다.');
    const envelope = parsed as Partial<Envelope>;
    if (envelope.version !== STORAGE_VERSION || !Array.isArray(envelope.items) || !Array.isArray(envelope.generations)) throw new Error('저장된 정기 거래 버전을 확인할 수 없습니다.');
    const items = envelope.items.map(normalizeItem);
    const generations = envelope.generations.map((value, index) => {
        if (!value || typeof value !== 'object') throw new Error(`반복 거래 생성 기록 ${index + 1}번이 올바르지 않습니다.`);
        const entry = value as FixedExpenseGeneration;
        if (!validMonth(entry.month) || typeof entry.fixed_expense_id !== 'string' || !entry.fixed_expense_id || typeof entry.transaction_id !== 'string' || !entry.transaction_id || (entry.status !== 'pending' && entry.status !== 'completed') || !entry.snapshot || typeof entry.snapshot !== 'object' || !validDate(entry.snapshot.date) || !Number.isSafeInteger(entry.snapshot.amount) || entry.snapshot.amount <= 0) throw new Error(`반복 거래 생성 기록 ${index + 1}번이 올바르지 않습니다.`);
        return entry;
    });
    const keys = generations.map((entry) => `${entry.month}:${entry.fixed_expense_id}:${entry.occurrence_date || entry.snapshot.date}`);
    if (new Set(keys).size !== keys.length) throw new Error('반복 거래 생성 기록이 중복되어 기존 데이터를 변경하지 않았습니다.');
    return { version: 1, items, generations };
};
const writeLocal = (value: Envelope) => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(value)); } catch { throw new Error('정기 거래 정보를 브라우저에 저장하지 못했습니다.'); } };
const occurrenceKey = (entry: FixedExpenseGeneration, date?: string) => `${entry.month}:${entry.fixed_expense_id}:${date || entry.occurrence_date || entry.snapshot.date}`;
const localRepository = {
    list(): FixedExpense[] { return readLocal().items; },
    listGenerations(month?: string): FixedExpenseGeneration[] { const rows = readLocal().generations; return month ? rows.filter((row) => row.month === month) : rows; },
    create(input: FixedExpenseInput): FixedExpense { const envelope = readLocal(); const timestamp = nowIso(); const item = normalizeItem({ ...input, id: makeId(), created_at: timestamp, updated_at: timestamp }, envelope.items.length); writeLocal({ ...envelope, items: [...envelope.items, item] }); return item; },
    update(id: string, input: FixedExpenseInput): FixedExpense { const envelope = readLocal(); const old = envelope.items.find((item) => item.id === id); if (!old) throw new Error('수정할 정기 항목을 찾을 수 없습니다.'); const updated = normalizeItem({ ...old, ...input, updated_at: nowIso() }, 0); writeLocal({ ...envelope, items: envelope.items.map((item) => item.id === id ? updated : item) }); return updated; },
    delete(id: string): void { const envelope = readLocal(); if (!envelope.items.some((item) => item.id === id)) throw new Error('삭제할 정기 항목을 찾을 수 없습니다.'); writeLocal({ ...envelope, items: envelope.items.filter((item) => item.id !== id) }); },
    generationStatus(month: string, id: string, occurrenceDate?: string): FixedExpenseGeneration | null { if (!validMonth(month)) throw new Error('생성 대상 월은 YYYY-MM 형식이어야 합니다.'); return readLocal().generations.find((entry) => entry.month === month && entry.fixed_expense_id === id && (!occurrenceDate || occurrenceKey(entry, occurrenceDate) === `${month}:${id}:${occurrenceDate}`)) || null; },
    async reserveGeneration(month: string, id: string, snapshot: FixedExpenseTransactionSnapshot, occurrenceDate?: string): Promise<FixedExpenseGeneration | null> { if (!validMonth(month)) throw new Error('생성 대상 월은 YYYY-MM 형식이어야 합니다.'); const envelope = readLocal(); const existing = envelope.generations.find((entry) => entry.month === month && entry.fixed_expense_id === id && occurrenceKey(entry, occurrenceDate) === `${month}:${id}:${occurrenceDate || snapshot.date}`); if (existing) return existing.status === 'completed' ? null : existing; if (!envelope.items.some((item) => item.id === id)) throw new Error('정기 항목을 찾을 수 없습니다.'); const reservation: FixedExpenseGeneration = { month, fixed_expense_id: id, transaction_id: await makeTransactionId(month, id, occurrenceDate), status: 'pending', snapshot, ...(occurrenceDate ? { occurrence_date: occurrenceDate } : {}) }; writeLocal({ ...envelope, generations: [...envelope.generations, reservation] }); return reservation; },
    markGenerated(month: string, id: string, transactionId: string, occurrenceDate?: string): void { const envelope = readLocal(); const target = envelope.generations.find((entry) => entry.month === month && entry.fixed_expense_id === id && entry.transaction_id === transactionId && (!occurrenceDate || entry.occurrence_date === occurrenceDate)); if (!target) throw new Error('정기 거래 생성 예약을 찾지 못했습니다.'); if (target.status === 'completed') return; writeLocal({ ...envelope, generations: envelope.generations.map((entry) => entry === target ? { ...entry, status: 'completed' } : entry) }); },
};

export const localFixedExpenseRepository = {
    loadAll(month?: string): { items: FixedExpense[]; generations: FixedExpenseGeneration[] } { return { items: localRepository.list(), generations: localRepository.listGenerations(month) }; },
};

export const fixedExpenseRepository = {
    list(): FixedExpense[] { if (!supabase) return localRepository.list(); throw new Error('온라인 정기 거래는 비동기 loadAll()을 사용해야 합니다.'); },
    async loadAll(month?: string): Promise<{ items: FixedExpense[]; generations: FixedExpenseGeneration[] }> { if (!supabase) return { items: localRepository.list(), generations: localRepository.listGenerations(month) }; const [items, generations] = await Promise.all([recurringSyncRepository.list(), recurringSyncRepository.listGenerations(month)]); return { items, generations: generations as FixedExpenseGeneration[] }; },
    create(input: FixedExpenseInput): FixedExpense { if (supabase) throw new Error('온라인 정기 거래는 createOnline()을 사용해야 합니다.'); return localRepository.create(input); },
    async createOnline(input: FixedExpenseInput): Promise<FixedExpense> { return supabase ? recurringSyncRepository.create(input) : localRepository.create(input); },
    update(id: string, input: FixedExpenseInput): FixedExpense { if (supabase) throw new Error('온라인 정기 거래는 updateOnline()을 사용해야 합니다.'); return localRepository.update(id, input); },
    async updateOnline(id: string, input: FixedExpenseInput): Promise<FixedExpense> { return supabase ? recurringSyncRepository.update(id, input) : localRepository.update(id, input); },
    delete(id: string): void { if (supabase) throw new Error('온라인 정기 거래는 deleteOnline()을 사용해야 합니다.'); localRepository.delete(id); },
    async deleteOnline(id: string): Promise<void> { if (supabase) return recurringSyncRepository.delete(id); localRepository.delete(id); },
    generationStatus(month: string, id: string, occurrenceDate?: string): FixedExpenseGeneration | null { if (supabase) throw new Error('온라인 생성 상태는 loadAll()로 조회해야 합니다.'); return localRepository.generationStatus(month, id, occurrenceDate); },
    async generationStatusOnline(month: string, id: string, occurrenceDate: string): Promise<FixedExpenseGeneration | null> { return supabase ? await recurringSyncRepository.generationStatus(month, id, occurrenceDate) as FixedExpenseGeneration | null : localRepository.generationStatus(month, id, occurrenceDate); },
    reserveGeneration(month: string, id: string, snapshot: FixedExpenseTransactionSnapshot, occurrenceDate?: string): Promise<FixedExpenseGeneration | null> { if (supabase) throw new Error('온라인 생성 상태는 reserveGenerationOnline()을 사용해야 합니다.'); return localRepository.reserveGeneration(month, id, snapshot, occurrenceDate); },
    async reserveGenerationOnline(month: string, id: string, snapshot: FixedExpenseTransactionSnapshot, occurrenceDate: string): Promise<FixedExpenseGeneration> { if (!supabase) { const reservation = await localRepository.reserveGeneration(month, id, snapshot, occurrenceDate); if (!reservation) throw new Error('이미 생성 완료된 정기 거래입니다.'); return reservation; } const transactionId = await makeTransactionId(month, id, occurrenceDate); return await recurringSyncRepository.reserveGeneration(month, id, snapshot as unknown as Record<string, unknown>, occurrenceDate, transactionId) as FixedExpenseGeneration; },
    markGenerated(month: string, id: string, transactionId: string, occurrenceDate?: string): void { if (supabase) throw new Error('온라인 생성 상태는 markGeneratedOnline()을 사용해야 합니다.'); localRepository.markGenerated(month, id, transactionId, occurrenceDate); },
    async markGeneratedOnline(month: string, id: string, transactionId: string, occurrenceDate: string): Promise<void> { if (supabase) await recurringSyncRepository.markGenerated(month, id, transactionId, occurrenceDate); else localRepository.markGenerated(month, id, transactionId, occurrenceDate); },
};
