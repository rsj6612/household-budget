import { filterTransactions } from './transactionFilters';
import type { TransactionFilterOptions } from './transactionFilters';
import { calculateTransactionSearchSummary } from './transactionSearchSummary';
import type { TransactionRecord } from './transactionRepository';

const assert = (condition: unknown, message: string): void => { if (!condition) throw new Error(message); };
const transactions: TransactionRecord[] = [
    { id: 'i1', date: '2025-01-03', kind: 'income', amount: 300000, category: '급여', payment_method: '계좌', memo: '월급', created_at: '', updated_at: '' },
    { id: 'e1', date: '2025-01-04', kind: 'expense', amount: 12000, category: '식비', payment_method: '카드', memo: '점심', created_at: '', updated_at: '' },
    { id: 's1', date: '2025-01-05', kind: 'expense', amount: 50000, category: '저축', payment_method: '계좌', memo: '정기 저축 계획 납입: 적금', created_at: '', updated_at: '' },
    { id: 'e2', date: '2025-02-04', kind: 'expense', amount: 8000, category: '교통', payment_method: '카드', memo: '버스', created_at: '', updated_at: '' },
];
const base: TransactionFilterOptions = { selectedDate: '2025-01-01', scope: 'all-dates', fromDate: '', toDate: '', category: 'all', kind: 'all', query: '' };
const summarize = (options: Partial<TransactionFilterOptions> = {}, rows = transactions) => calculateTransactionSearchSummary(filterTransactions(rows, { ...base, ...options }));

const all = summarize();
assert(all.count === 4 && all.income === 300000n && all.expense === 20000n && all.saving === 50000n && all.balance === 230000n, '전체 합계 또는 유형 분리 오류');
console.log('all transactions and mixed types: ok');

const byQuery = summarize({ query: '점심' });
assert(byQuery.count === 1 && byQuery.expense === 12000n && byQuery.income === 0n && byQuery.saving === 0n, '검색어 요약 오류');
console.log('query filter: ok');

const byDate = summarize({ fromDate: '2025-01-04', toDate: '2025-01-05' });
assert(byDate.count === 2 && byDate.expense === 12000n && byDate.saving === 50000n, '날짜 범위 요약 오류');
console.log('date range filter: ok');

const byCategory = summarize({ category: '교통' });
assert(byCategory.count === 1 && byCategory.expense === 8000n, '항목 필터 요약 오류');
console.log('category filter: ok');

const byKind = summarize({ kind: 'income' });
assert(byKind.count === 1 && byKind.income === 300000n && byKind.expense === 0n && byKind.saving === 0n, '거래 유형 필터 요약 오류');
console.log('kind filter: ok');

const none = summarize({ query: '없는 거래' });
assert(none.count === 0 && none.income === 0n && none.expense === 0n && none.saving === 0n && none.balance === 0n, '검색 결과 없음 요약 오류');
console.log('empty result: ok');

const edited = transactions.map((item) => item.id === 'e1' ? { ...item, amount: 15000 } : item).filter((item) => item.id !== 's1');
const afterMutation = summarize({}, edited);
assert(afterMutation.count === 3 && afterMutation.expense === 23000n && afterMutation.saving === 0n, '수정·삭제 후 합계 갱신 오류');
console.log('edit/delete refresh: ok');
