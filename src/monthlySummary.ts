export type MonthlyTransaction = {
    kind: 'income' | 'expense';
    amount: number;
    memo?: string;
    category?: string;
};

export type MonthlyTotals = {
    income: bigint;
    expense: bigint;
    saving: bigint;
    balance: bigint;
};

export const isSavingTransaction = (transaction: Pick<MonthlyTransaction, 'memo' | 'category'>): boolean =>
    transaction.memo?.includes('정기 저축 계획 납입:') === true;

/** 원 단위 정수를 BigInt로 합산하고, 정기 저축 계획은 소비 지출과 분리합니다. */
export const calculateMonthlyTotals = (transactions: readonly MonthlyTransaction[]): MonthlyTotals => {
    let income = 0n;
    let expense = 0n;
    let saving = 0n;

    for (const transaction of transactions) {
        if (!Number.isSafeInteger(transaction.amount) || transaction.amount < 0) throw new Error('월별 합계에는 안전한 원 단위 정수 금액만 사용할 수 있습니다.');
        const amount = BigInt(transaction.amount);
        if (transaction.kind === 'income') income += amount;
        else if (isSavingTransaction(transaction)) saving += amount;
        else expense += amount;
    }
    return { income, expense, saving, balance: income - expense - saving };
};
