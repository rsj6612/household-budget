export const TRANSACTION_FIELD_LIMITS = { category: 24, paymentMethod: 32, memo: 200 } as const;

export type ValidatableTransaction = {
    date: string;
    kind: 'income' | 'expense';
    amount: number;
    category: string;
    payment_method: string;
    memo: string;
};

export const validateTransactionInput = (input: ValidatableTransaction): void => {
    if (typeof input.category !== 'string' || !input.category.trim()) throw new Error('거래 항목을 입력해 주세요.');
    if (input.category.trim().length > TRANSACTION_FIELD_LIMITS.category) throw new Error(`거래 항목은 ${TRANSACTION_FIELD_LIMITS.category}자 이내로 입력해 주세요.`);
    if (typeof input.payment_method !== 'string' || !input.payment_method.trim()) throw new Error('결제 수단을 입력해 주세요.');
    if (input.payment_method.trim().length > TRANSACTION_FIELD_LIMITS.paymentMethod) throw new Error(`결제수단은 ${TRANSACTION_FIELD_LIMITS.paymentMethod}자 이내로 입력해 주세요.`);
    if (typeof input.memo !== 'string') throw new Error('메모 형식이 올바르지 않습니다.');
    if (input.memo.length > TRANSACTION_FIELD_LIMITS.memo) throw new Error(`메모는 ${TRANSACTION_FIELD_LIMITS.memo}자 이내로 입력해 주세요.`);
};
