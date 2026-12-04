export type BudgetUsage = {
    percent: number | null;
    fillPercent: number;
    remaining: bigint;
    over: boolean;
};

export const calculateBudgetUsage = (expense: bigint, budget: number): BudgetUsage => {
    if (expense < 0n) throw new Error('월 지출 합계는 0원 이상이어야 합니다.');
    if (!Number.isSafeInteger(budget) || budget < 0) throw new Error('예산은 0원 이상의 원 단위 정수여야 합니다.');
    if (budget === 0) {
        return { percent: null, fillPercent: expense > 0n ? 100 : 0, remaining: -expense, over: expense > 0n };
    }

    const budgetValue = BigInt(budget);
    const percent = Number((expense * 10000n) / budgetValue) / 100;
    return {
        percent,
        fillPercent: Math.min(100, percent),
        remaining: budgetValue - expense,
        over: expense > budgetValue,
    };
};
