export type TransactionFilterKind = 'all' | 'income' | 'expense';

export type FilterableTransaction = {
    date: string;
    kind: 'income' | 'expense';
    category: string;
    memo: string;
    payment_method: string;
    amount: number;
};

export type TransactionFilterOptions = {
    selectedDate: string;
    fromDate: string;
    toDate: string;
    scope?: 'selected-date' | 'all-dates';
    category: string;
    kind: TransactionFilterKind;
    query: string;
};

/** 목록 표시 전용 필터이며 입력 배열/원본 거래 객체는 변경하지 않습니다. */
export const filterTransactions = <T extends FilterableTransaction>(
    transactions: readonly T[],
    options: TransactionFilterOptions,
): T[] => {
    const hasDateRange = Boolean(options.fromDate || options.toDate);
    const allDates = options.scope === 'all-dates';
    const query = options.query.trim().toLocaleLowerCase('ko-KR');

    return transactions.filter((transaction) => {
        const matchesDate = hasDateRange
            ? (!options.fromDate || transaction.date >= options.fromDate)
            && (!options.toDate || transaction.date <= options.toDate)
            : allDates || transaction.date === options.selectedDate;
        const matchesCategory = options.category === 'all' || transaction.category === options.category;
        const matchesKind = options.kind === 'all' || transaction.kind === options.kind;
        const searchableText = `${transaction.category} ${transaction.memo} ${transaction.payment_method} ${transaction.amount}`.toLocaleLowerCase('ko-KR');
        return matchesDate && matchesCategory && matchesKind && (!query || searchableText.includes(query));
    });
};
