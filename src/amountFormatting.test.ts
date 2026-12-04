import { formatAmountInput, readAmountKorean, stripAmountFormatting } from './amountFormatting';

const assertEqual = (actual: string, expected: string, message: string): void => {
    if (actual !== expected) throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
};

assertEqual(formatAmountInput('0'), '0', 'zero grouping');
assertEqual(formatAmountInput('1000'), '1,000', 'thousands grouping');
assertEqual(formatAmountInput('1234000'), '1,234,000', 'large grouping');
assertEqual(stripAmountFormatting('1,234,000'), '1234000', 'paste normalization');
assertEqual(stripAmountFormatting('12abc3'), '123', 'non-digit cleanup');
assertEqual(readAmountKorean(''), '', 'empty reading');
assertEqual(readAmountKorean('0'), '영 원', 'zero reading');
assertEqual(readAmountKorean('1000'), '천 원', 'thousand reading');
assertEqual(readAmountKorean('15000'), '일만 오천 원', 'ten-thousand reading');
assertEqual(readAmountKorean('1234000'), '백이십삼만 사천 원', 'million reading');
assertEqual(readAmountKorean('-12000'), '마이너스 일만 이천 원', 'negative reading');
assertEqual(readAmountKorean('12345678901234567890'), '천이백삼십사경 오천육백칠십팔조 구천십이억 삼천사백오십육만 칠천팔백구십 원', 'large amount reading');
console.log('amount formatting and Korean reading: ok');
