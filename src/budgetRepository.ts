import { monthlyBudgetRepository } from './syncRepositories';
import { supabase } from './supabase';

const STORAGE_KEY = 'dalgeul.monthly-budgets.v1';
const STORAGE_VERSION = 1;
type BudgetEnvelope = { version: 1; budgets: Record<string, number> };
const isMonthKey = (value: string): boolean => /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && Number(value.slice(0, 4)) >= 1;
const validateAmount = (amount: number): void => { if (!Number.isSafeInteger(amount) || amount < 0) throw new Error('예산은 0원 이상의 원 단위 정수로 입력해 주세요.'); };

const readBudgets = (): Record<string, number> => {
    let raw: string | null;
    try { raw = localStorage.getItem(STORAGE_KEY); } catch { throw new Error('예산을 브라우저 저장소에서 읽지 못했습니다.'); }
    if (raw === null) return {};
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { throw new Error('저장된 예산 데이터가 손상되었습니다. 데이터는 삭제하지 않았습니다.'); }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('저장된 예산 데이터 형식이 올바르지 않습니다.');
    const envelope = parsed as Partial<BudgetEnvelope>;
    if (envelope.version !== STORAGE_VERSION || !envelope.budgets || typeof envelope.budgets !== 'object' || Array.isArray(envelope.budgets)) throw new Error('저장된 예산 데이터 버전을 이해할 수 없습니다.');
    const budgets: Record<string, number> = {};
    for (const [month, amount] of Object.entries(envelope.budgets)) {
        if (!isMonthKey(month) || typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 0) throw new Error('저장된 월 예산 데이터가 올바르지 않습니다.');
        budgets[month] = amount;
    }
    return budgets;
};
const writeBudgets = (budgets: Record<string, number>): void => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, budgets } satisfies BudgetEnvelope)); }
    catch { throw new Error('예산을 브라우저에 저장하지 못했습니다.'); }
};

export const localBudgetRepository = {
    listAll(): Array<{ month: string; amount: number; revision: number }> { return Object.entries(readBudgets()).map(([month, amount]) => ({ month, amount, revision: 1 })); },
    getMonth(month: string): number | null { if (!isMonthKey(month)) throw new Error('예산 월은 YYYY-MM 형식이어야 합니다.'); const budgets = readBudgets(); return Object.prototype.hasOwnProperty.call(budgets, month) ? budgets[month] : null; },
    setMonth(month: string, amount: number): void { if (!isMonthKey(month)) throw new Error('예산 월은 YYYY-MM 형식이어야 합니다.'); validateAmount(amount); writeBudgets({ ...readBudgets(), [month]: amount }); },
    deleteMonth(month: string): void { if (!isMonthKey(month)) throw new Error('예산 월은 YYYY-MM 형식이어야 합니다.'); const budgets = readBudgets(); if (!Object.prototype.hasOwnProperty.call(budgets, month)) return; delete budgets[month]; writeBudgets(budgets); },
};

export const budgetRepository = {
    getMonth(month: string): Promise<number | null> { return supabase ? monthlyBudgetRepository.getMonth(month) : Promise.resolve(localBudgetRepository.getMonth(month)); },
    listAll(): Promise<Array<{ month: string; amount: number; revision: number }>> { return supabase ? monthlyBudgetRepository.listAll() : Promise.resolve(Object.entries(readBudgets()).map(([month, amount]) => ({ month, amount, revision: 1 }))); },
    setMonth(month: string, amount: number): Promise<void> { return supabase ? monthlyBudgetRepository.setMonth(month, amount) : Promise.resolve(localBudgetRepository.setMonth(month, amount)); },
    deleteMonth(month: string): Promise<void> { return supabase ? monthlyBudgetRepository.deleteMonth(month) : Promise.resolve(localBudgetRepository.deleteMonth(month)); },
};
