import type { TransactionRecord } from './transactionRepository';

export type DailySpending = { day: number; amount: bigint };

export const getDaysInMonth = (month: string): number => {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('월은 YYYY-MM 형식이어야 합니다.');
    const [year, monthNumber] = month.split('-').map(Number);
    return new Date(year, monthNumber, 0).getDate();
};

/** 선택 월의 실제 소비 지출만 날짜별로 합산하며, 수입과 저축 계획은 제외합니다. */
export const calculateDailySpending = (transactions: readonly TransactionRecord[], month: string): DailySpending[] => {
    const daysInMonth = getDaysInMonth(month);
    const totals = new Map<number, bigint>();
    for (const transaction of transactions) {
        if (!transaction.date.startsWith(`${month}-`) || transaction.kind !== 'expense' || transaction.memo?.includes('정기 저축 계획 납입:')) continue;
        const day = Number(transaction.date.slice(-2));
        if (!Number.isInteger(day) || day < 1 || day > daysInMonth) continue;
        totals.set(day, (totals.get(day) || 0n) + BigInt(transaction.amount));
    }
    return Array.from({ length: daysInMonth }, (_, index) => ({ day: index + 1, amount: totals.get(index + 1) || 0n }));
};
