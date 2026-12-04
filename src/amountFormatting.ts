const SMALL_DIGITS = ['', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구'];
const SMALL_UNITS = ['', '십', '백', '천'];
const LARGE_UNITS = ['', '만', '억', '조', '경'];

export const stripAmountFormatting = (value: string): string => {
    const negative = value.includes('-');
    const digits = value.replace(/\D/g, '');
    return `${negative ? '-' : ''}${digits}`;
};

export const formatAmountInput = (value: string): string => {
    const digits = stripAmountFormatting(value);
    if (!digits || digits === '-') return digits;
    const negative = digits.startsWith('-');
    const integer = digits.replace('-', '').replace(/^0+(?=\d)/, '');
    const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return `${negative ? '-' : ''}${grouped}`;
};

const readGroup = (value: number): string => {
    let result = '';
    for (let position = 3; position >= 0; position--) {
        const digit = Math.floor(value / (10 ** position)) % 10;
        if (!digit) continue;
        result += (digit === 1 && position > 0 ? '' : SMALL_DIGITS[digit]) + SMALL_UNITS[position];
    }
    return result;
};

export const readAmountKorean = (value: string): string => {
    const digits = stripAmountFormatting(value);
    if (!digits || digits === '-') return '';
    const negative = digits.startsWith('-');
    const raw = digits.replace('-', '').replace(/^0+(?=\d)/, '');
    const amount = BigInt(raw || '0');
    if (amount === 0n) return `${negative ? '마이너스 ' : ''}영 원`;
    const groups: number[] = [];
    let remaining = amount;
    while (remaining > 0n) {
        groups.push(Number(remaining % 10000n));
        remaining /= 10000n;
    }
    if (groups.length > LARGE_UNITS.length) return '금액이 너무 큽니다';
    const parts: string[] = [];
    for (let index = groups.length - 1; index >= 0; index--) {
        if (!groups[index]) continue;
        parts.push(`${readGroup(groups[index])}${LARGE_UNITS[index]}`);
    }
    return `${negative ? '마이너스 ' : ''}${parts.join(' ')} 원`;
};
