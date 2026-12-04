import { calculateDailySpending, getDaysInMonth } from './monthlySpendingTrendData';
import type { TransactionRecord } from './transactionRepository';

const assert = (condition: unknown, message: string): void => { if (!condition) throw new Error(message); };
const row = (id: string, date: string, kind: 'income' | 'expense', amount: number, memo = ''): TransactionRecord => ({
    id, date, kind, amount, category: '검증용', payment_method: '기타', memo, created_at: '', updated_at: '',
});

const transactions = [
    row('income', '2025-01-06', 'income', 500000),
    row('expense-one', '2025-01-06', 'expense', 1200),
    row('expense-two', '2025-01-06', 'expense', 800),
    row('saving', '2025-01-07', 'expense', 30000, '정기 저축 계획 납입: 적금'),
    row('outside-prev', '2024-12-31', 'expense', 7000),
    row('outside-next', '2025-02-01', 'expense', 9000),
];
const january = calculateDailySpending(transactions, '2025-01');
assert(january.length === 31 && january[0].day === 1 && january[30].day === 31, '1월 날짜 범위 또는 일수 오류');
assert(january[0].amount === 0n, '지출 없는 날짜가 0원이 아님');
assert(january[5].amount === 2000n, '복수 지출 거래 합산 또는 수입 제외 오류');
assert(january[6].amount === 0n, '저축 납입이 소비 지출 그래프에 포함됨');
assert(january.reduce((sum, day) => sum + day.amount, 0n) === 2000n, '일별 지출 합계가 월 소비 지출과 불일치');

const leapFebruary = calculateDailySpending([row('leap', '2024-02-29', 'expense', 1400)], '2024-02');
assert(leapFebruary.length === 29 && leapFebruary[28].amount === 1400n, '윤년 2월 날짜 수 오류');
assert(getDaysInMonth('2025-02') === 28 && getDaysInMonth('2025-04') === 30, '월별 일수 계산 오류');

const noExpenseMonth = calculateDailySpending([row('income-only', '2025-03-10', 'income', 10000)], '2025-03');
assert(noExpenseMonth.length === 31 && noExpenseMonth.every((day) => day.amount === 0n), '지출 없는 달의 값이 0으로 채워지지 않음');
console.log('monthly daily spending: zero days, multi-transaction sums, excluded types, month bounds, and empty month: ok');
