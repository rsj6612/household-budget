import { calculateCategoryBudgetSummary } from './categoryBudgetSummary';
import { calculateMonthlyTotals } from './monthlySummary';
import type { MonthlyTransaction } from './monthlySummary';

const assert = (condition: unknown, message: string): void => { if (!condition) throw new Error(message); };
const cases: Array<{ name: string; rows: MonthlyTransaction[]; budgets: Record<string, number>; monthly: number | null }> = [
    { name: 'unbudgeted', rows: [{ kind: 'expense', amount: 2500, category: '식비' }], budgets: {}, monthly: 10000 },
    { name: 'under-budget and zero-spend category', rows: [{ kind: 'expense', amount: 2500, category: '식비' }], budgets: { 식비: 5000, 교통: 2000 }, monthly: 10000 },
    { name: 'over-budget', rows: [{ kind: 'expense', amount: 6000, category: '식비' }], budgets: { 식비: 5000 }, monthly: 10000 },
    {
        name: 'income/saving excluded and unclassified retained', rows: [
            { kind: 'income', amount: 10000, category: '급여' },
            { kind: 'expense', amount: 1000, category: '식비' },
            { kind: 'expense', amount: 700, category: '적금', memo: '정기 저축 계획 납입: 적금' },
            { kind: 'expense', amount: 300, category: '' },
        ], budgets: {}, monthly: null
    },
];

for (const test of cases) {
    const summary = calculateCategoryBudgetSummary(test.rows, test.budgets, test.monthly);
    const overallExpense = calculateMonthlyTotals(test.rows).expense;
    assert(summary.expenseTotal === overallExpense, `${test.name}: 카테고리 합계와 전체 소비 지출이 다릅니다.`);
    if (test.name === 'unbudgeted') assert(summary.rows[0].budget === null && summary.rows[0].expense === 2500n, '예산 미설정 상태 오류');
    if (test.name === 'under-budget and zero-spend category') assert(summary.rows.find((row) => row.category === '교통')?.expense === 0n && summary.monthlyBudgetDifference === 3000n, '미사용 카테고리 또는 총예산 차이 오류');
    if (test.name === 'over-budget') assert(summary.rows[0].usage?.over && summary.rows[0].usage.remaining === -1000n, '초과액 계산 오류');
    if (test.name === 'income/saving excluded and unclassified retained') assert(summary.expenseTotal === 1300n && summary.rows.find((row) => row.category === '미분류')?.expense === 300n, '수입·저축 제외 또는 미분류 합계 오류');
    console.log(`${test.name}: ok (${summary.expenseTotal})`);
}

console.log('category budget summary cases: ok');
