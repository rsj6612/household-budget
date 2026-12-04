import { calculateMonthlyTotals, type MonthlyTransaction } from './monthlySummary';

export type TransactionSearchSummary = {
    count: number;
    income: bigint;
    expense: bigint;
    saving: bigint;
    balance: bigint;
};

/** 현재 검색·필터를 통과한 거래만 요약하며 잔액은 수입 − 소비 지출 − 저축 납입입니다. */
export const calculateTransactionSearchSummary = (
    transactions: readonly MonthlyTransaction[],
): TransactionSearchSummary => ({
    count: transactions.length,
    ...calculateMonthlyTotals(transactions),
});
