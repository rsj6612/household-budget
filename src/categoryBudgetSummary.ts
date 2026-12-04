import { isSavingTransaction, type MonthlyTransaction } from './monthlySummary';
import { calculateBudgetUsage, type BudgetUsage } from './budgetSummary';

export const UNCLASSIFIED_CATEGORY = '미분류';

export type CategoryBudgetRow = {
    category: string;
    budget: number | null;
    expense: bigint;
    usage: BudgetUsage | null;
};

export type CategoryBudgetSummary = {
    rows: CategoryBudgetRow[];
    expenseTotal: bigint;
    budgetTotal: bigint;
    monthlyBudgetDifference: bigint | null;
};

export const calculateCategoryBudgetSummary = (
    transactions: readonly MonthlyTransaction[],
    budgets: Readonly<Record<string, number>>,
    monthlyBudget: number | null,
): CategoryBudgetSummary => {
    const expenses = new Map<string, bigint>();
    for (const transaction of transactions) {
        if (!Number.isSafeInteger(transaction.amount) || transaction.amount < 0) throw new Error('카테고리별 지출은 안전한 원 단위 정수여야 합니다.');
        if (transaction.kind !== 'expense' || isSavingTransaction(transaction)) continue;
        const category = transaction.category?.trim() || UNCLASSIFIED_CATEGORY;
        expenses.set(category, (expenses.get(category) || 0n) + BigInt(transaction.amount));
    }

    for (const [category, budget] of Object.entries(budgets)) {
        if (!category.trim() || !Number.isSafeInteger(budget) || budget < 0) throw new Error('카테고리 예산은 이름과 0원 이상의 원 단위 정수가 필요합니다.');
        if (!expenses.has(category)) expenses.set(category, 0n);
    }

    const categories = [...expenses.keys()].sort((left, right) => left.localeCompare(right, 'ko'));
    const rows = categories.map((category): CategoryBudgetRow => {
        const budget = Object.prototype.hasOwnProperty.call(budgets, category) ? budgets[category] : null;
        const expense = expenses.get(category) || 0n;
        return { category, budget, expense, usage: budget === null ? null : calculateBudgetUsage(expense, budget) };
    });
    const expenseTotal = rows.reduce((sum, row) => sum + row.expense, 0n);
    const budgetTotal = Object.values(budgets).reduce((sum, amount) => sum + BigInt(amount), 0n);
    const monthlyBudgetDifference = monthlyBudget === null ? null : BigInt(monthlyBudget) - budgetTotal;
    return {
        rows,
        expenseTotal,
        budgetTotal,
        monthlyBudgetDifference,
    };
};
