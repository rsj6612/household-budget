import { categoryBudgetSyncRepository } from './syncRepositories';
import { supabase } from './supabase';

const STORAGE_KEY = 'dalgeul.category-budgets.v1';
const STORAGE_VERSION = 1;
type CategoryBudgetEnvelope = { version: 1; budgets: Record<string, Record<string, number>> };
const isMonthKey = (value: string): boolean => /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && Number(value.slice(0, 4)) >= 1;
const validateAmount = (amount: number): void => { if (!Number.isSafeInteger(amount) || amount < 0) throw new Error('카테고리 예산은 0원 이상의 원 단위 정수로 입력해 주세요.'); };
const readBudgets = (): CategoryBudgetEnvelope['budgets'] => {
    let raw: string | null;
    try { raw = localStorage.getItem(STORAGE_KEY); } catch { throw new Error('카테고리 예산을 브라우저 저장소에서 읽지 못했습니다.'); }
    if (raw === null) return {};
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { throw new Error('저장된 카테고리 예산이 손상되었습니다.'); }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('저장된 카테고리 예산 형식이 올바르지 않습니다.');
    const envelope = parsed as Partial<CategoryBudgetEnvelope>;
    if (envelope.version !== STORAGE_VERSION || !envelope.budgets || typeof envelope.budgets !== 'object' || Array.isArray(envelope.budgets)) throw new Error('저장된 카테고리 예산 버전을 확인할 수 없습니다.');
    const result: CategoryBudgetEnvelope['budgets'] = {};
    for (const [month, monthBudgets] of Object.entries(envelope.budgets)) {
        if (!isMonthKey(month) || !monthBudgets || typeof monthBudgets !== 'object' || Array.isArray(monthBudgets)) throw new Error('저장된 월별 카테고리 예산 데이터가 올바르지 않습니다.');
        result[month] = {};
        for (const [category, amount] of Object.entries(monthBudgets)) { if (!category.trim() || typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 0) throw new Error('저장된 카테고리 예산 항목이 올바르지 않습니다.'); result[month][category] = amount; }
    }
    return result;
};
const writeBudgets = (budgets: CategoryBudgetEnvelope['budgets']): void => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, budgets } satisfies CategoryBudgetEnvelope)); } catch { throw new Error('카테고리 예산을 브라우저에 저장하지 못했습니다.'); } };

export const localCategoryBudgetRepository = {
    listAll(): Array<{ month: string; category: string; amount: number; revision: number }> { return Object.entries(readBudgets()).flatMap(([month, entries]) => Object.entries(entries).map(([category, amount]) => ({ month, category, amount, revision: 1 }))); },
    getMonth(month: string): Record<string, number> { if (!isMonthKey(month)) throw new Error('예산 월은 YYYY-MM 형식이어야 합니다.'); return { ...(readBudgets()[month] || {}) }; },
    setCategory(month: string, category: string, amount: number): void { if (!isMonthKey(month)) throw new Error('예산 월은 YYYY-MM 형식이어야 합니다.'); const name = category.trim(); if (!name) throw new Error('예산을 연결할 카테고리를 선택해 주세요.'); validateAmount(amount); const budgets = readBudgets(); budgets[month] = { ...(budgets[month] || {}), [name]: amount }; writeBudgets(budgets); },
    deleteCategory(month: string, category: string): void { if (!isMonthKey(month)) throw new Error('예산 월은 YYYY-MM 형식이어야 합니다.'); const budgets = readBudgets(); if (!budgets[month] || !Object.prototype.hasOwnProperty.call(budgets[month], category)) return; delete budgets[month][category]; if (Object.keys(budgets[month]).length === 0) delete budgets[month]; writeBudgets(budgets); },
};

export const categoryBudgetRepository = {
    getMonth(month: string): Promise<Record<string, number>> { return supabase ? categoryBudgetSyncRepository.getMonth(month) : Promise.resolve(localCategoryBudgetRepository.getMonth(month)); },
    listAll(): Promise<Array<{ month: string; category: string; amount: number; revision: number }>> { return supabase ? categoryBudgetSyncRepository.listAll() : Promise.resolve(Object.entries(readBudgets()).flatMap(([month, entries]) => Object.entries(entries).map(([category, amount]) => ({ month, category, amount, revision: 1 })))); },
    setCategory(month: string, category: string, amount: number): Promise<void> { return supabase ? categoryBudgetSyncRepository.setCategory(month, category, amount) : Promise.resolve(localCategoryBudgetRepository.setCategory(month, category, amount)); },
    deleteCategory(month: string, category: string): Promise<void> { return supabase ? categoryBudgetSyncRepository.deleteCategory(month, category) : Promise.resolve(localCategoryBudgetRepository.deleteCategory(month, category)); },
};
