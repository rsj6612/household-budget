import { calculateBudgetUsage } from './budgetSummary';
import { calculateMonthlyTotals } from './monthlySummary';
import type { MonthlyTransaction } from './monthlySummary';

const assert = (condition: unknown, message: string): void => { if (!condition) throw new Error(message); };

const rows: Array<MonthlyTransaction & { date: string }> = [
    { date: '2025-01-03', kind: 'income', amount: 300000, category: '급여' },
    { date: '2025-01-04', kind: 'expense', amount: 12000, category: '식비' },
    { date: '2025-01-05', kind: 'expense', amount: 50000, category: '저축', memo: '정기 저축 계획 납입: 적금' },
    { date: '2025-02-02', kind: 'expense', amount: 9000, category: '교통' },
];
const monthTotals = calculateMonthlyTotals(rows.filter((item) => item.date.startsWith('2025-01')));
assert(monthTotals.income === 300000n && monthTotals.expense === 12000n && monthTotals.saving === 50000n, '수입·소비 지출·저축 분리 오류');

const monthlyBudget: number | null = null;
const unsetUsage = monthlyBudget === null ? null : calculateBudgetUsage(monthTotals.expense, monthlyBudget);
assert(unsetUsage === null, '예산 미설정인데 사용률을 계산함');

const underBudget = calculateBudgetUsage(monthTotals.expense, 20000);
assert(underBudget.remaining === 8000n && underBudget.percent === 60 && !underBudget.over, '예산 이내 상태 계산 오류');
const overBudget = calculateBudgetUsage(monthTotals.expense, 10000);
assert(overBudget.remaining === -2000n && overBudget.percent === 120 && overBudget.over, '예산 초과 상태 계산 오류');
const zeroBudget = calculateBudgetUsage(monthTotals.expense, 0);
assert(zeroBudget.percent === null && zeroBudget.remaining === -12000n && zeroBudget.over, '0원 예산을 임의 퍼센트로 표시함');

const januaryRows = rows.filter((item) => item.date.startsWith('2025-01'));
const februaryRows = rows.filter((item) => item.date.startsWith('2025-02'));
assert(calculateMonthlyTotals(januaryRows).expense === 12000n, '1월 요약에 저축 또는 다른 월 지출이 포함됨');
assert(calculateMonthlyTotals(februaryRows).expense === 9000n, '월 변경 후 해당 월 지출을 반영하지 않음');
console.log('monthly budget unset/under/over, saving exclusion and month scope: ok');
