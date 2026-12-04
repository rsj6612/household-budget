import { TRANSACTION_FIELD_LIMITS, validateTransactionInput } from './transactionValidation';
import type { TransactionInput } from './transactionRepository';

const assert = (condition: unknown, message: string): void => { if (!condition) throw new Error(message); };
const input: TransactionInput = { date: '2025-01-01', kind: 'expense', amount: 100, category: '식비', payment_method: '카드', memo: '' };
const expectValid = (overrides: Partial<TransactionInput>, label: string): void => {
    try { validateTransactionInput({ ...input, ...overrides }); }
    catch (error) { throw new Error(`${label} should be accepted: ${error instanceof Error ? error.message : String(error)}`); }
};
const expectInvalid = (overrides: Partial<TransactionInput>, message: string, label: string): void => {
    let actual = '';
    try { validateTransactionInput({ ...input, ...overrides }); }
    catch (error) { actual = error instanceof Error ? error.message : String(error); }
    assert(actual === message, `${label} should fail with a clear length message; got: ${actual}`);
};

expectValid({ category: '가'.repeat(TRANSACTION_FIELD_LIMITS.category) }, '24-char category');
expectInvalid({ category: '가'.repeat(25) }, '거래 항목은 24자 이내로 입력해 주세요.', '25-char category');
expectValid({ payment_method: '가'.repeat(TRANSACTION_FIELD_LIMITS.paymentMethod) }, '32-char payment method');
expectInvalid({ payment_method: '가'.repeat(33) }, '결제수단은 32자 이내로 입력해 주세요.', '33-char payment method');
expectValid({ memo: '가'.repeat(TRANSACTION_FIELD_LIMITS.memo) }, '200-char memo');
expectInvalid({ memo: '가'.repeat(201) }, '메모는 200자 이내로 입력해 주세요.', '201-char memo');
console.log('transaction field length limits: ok');
