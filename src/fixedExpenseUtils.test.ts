import { getFixedExpenseDate, getNextRecurringDate, getRecurringDates } from './fixedExpenseUtils';
import type { FixedExpense } from './fixedExpenseRepository';

const item = (overrides: Partial<FixedExpense> = {}): FixedExpense => ({
    id: 'test', name: 'test', amount: 100, category: '기타', payment_method: '계좌이체', due_day: 1,
    memo: '', active: true, created_at: '2025-01-01T00:00:00.000Z', updated_at: '2025-01-01T00:00:00.000Z',
    type: 'expense', recurrence: 'monthly', start_date: '2025-01-01', due_month: 1, ...overrides,
});

const assertDates = (actual: string[], expected: string[]) => {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`예상 ${JSON.stringify(expected)}, 실제 ${JSON.stringify(actual)}`);
};

export const runFixedExpenseUtilsTests = () => {
    if (getFixedExpenseDate('2025-02', 31) !== '2025-02-28') throw new Error('월말 날짜 클램프 실패');
    if (getFixedExpenseDate('2024-02', 31) !== '2024-02-29') throw new Error('윤년 월말 날짜 클램프 실패');
    assertDates(getRecurringDates(item({ due_day: 31 }), '2025-02'), ['2025-02-28']);
    assertDates(getRecurringDates(item({ start_date: '2024-01-01', recurrence: 'yearly', due_day: 29, due_month: 2 }), '2024-02'), ['2024-02-29']);
    assertDates(getRecurringDates(item({ recurrence: 'yearly', due_day: 29, due_month: 2 }), '2025-02'), ['2025-02-28']);
    assertDates(getRecurringDates(item({ recurrence: 'yearly', due_day: 29, due_month: 2 }), '2025-03'), []);
    assertDates(getRecurringDates(item({ recurrence: 'weekly', start_date: '2025-01-29', due_day: 3 }), '2025-02'), ['2025-02-05', '2025-02-12', '2025-02-19', '2025-02-26']);
    assertDates(getRecurringDates(item({ recurrence: 'weekly', start_date: '2025-02-27', due_day: 4 }), '2025-02'), ['2025-02-27']);
    assertDates(getRecurringDates(item({ recurrence: 'weekly', start_date: '2025-02-27', due_day: 4 }), '2025-03'), ['2025-03-06', '2025-03-13', '2025-03-20', '2025-03-27']);
    assertDates(getRecurringDates(item({ recurrence: 'weekly', start_date: '2025-02-27', due_day: 1 }), '2025-03'), ['2025-03-03', '2025-03-10', '2025-03-17', '2025-03-24', '2025-03-31']);
    assertDates(getRecurringDates(item({ start_date: '2025-03-01', due_day: 1 }), '2025-02'), []);
    if (getNextRecurringDate(item({ due_day: 31 }), '2025-02-28') !== '2025-02-28') throw new Error('당일 예정일 조회 실패');
    if (getNextRecurringDate(item({ due_day: 31 }), '2025-03-01') !== '2025-03-31') throw new Error('월말 다음 예정일 계산 실패');
    if (getNextRecurringDate(item({ recurrence: 'yearly', due_day: 29, due_month: 2 }), '2025-03-01') !== '2026-02-28') throw new Error('연간 다음 예정일 계산 실패');
    if (getNextRecurringDate(item({ recurrence: 'weekly', due_day: 1 }), '2025-02-28') !== '2025-03-03') throw new Error('주간 다음 예정일 계산 실패');
    if (getNextRecurringDate(item({ active: false }), '2025-02-01') !== null) throw new Error('비활성 일정이 다음 예정일에 포함됨');
    if (getNextRecurringDate(item({ start_date: '2099-01-01', recurrence: 'yearly', due_month: 1 }), '2025-02-01') !== '2099-01-01') throw new Error('시작일 이후 첫 예정일 계산 실패');
};
