import { ChangeEvent, InputHTMLAttributes, MutableRefObject, Ref, useRef } from 'react';
import { formatAmountInput, readAmountKorean, stripAmountFormatting } from './amountFormatting';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange' | 'onPaste' | 'min' | 'max' | 'step'> & {
    value: string;
    onValueChange: (value: string) => void;
    allowNegative?: boolean;
    inputRef?: Ref<HTMLInputElement>;
    className?: string;
};

const cursorAfterDigits = (formatted: string, digitCount: number, negative: boolean): number => {
    if (digitCount === 0) return negative ? 1 : 0;
    let digitsSeen = 0;
    for (let index = 0; index < formatted.length; index++) {
        if (/\d/.test(formatted[index])) digitsSeen++;
        if (digitsSeen === digitCount) return index + 1;
    }
    return formatted.length;
};

export default function AmountInput({ value, onValueChange, allowNegative = false, inputRef, className, ...inputProps }: Props) {
    const internalRef = useRef<HTMLInputElement | null>(null);
    const setRefs = (node: HTMLInputElement | null) => {
        internalRef.current = node;
        if (typeof inputRef === 'function') inputRef(node);
        else if (inputRef) (inputRef as MutableRefObject<HTMLInputElement | null>).current = node;
    };
    const displayValue = formatAmountInput(value);
    const spokenAmount = readAmountKorean(value);

    const updateValue = (event: ChangeEvent<HTMLInputElement>) => {
        const input = event.currentTarget;
        const selectionStart = input.selectionStart ?? input.value.length;
        const beforeCaret = input.value.slice(0, selectionStart);
        const sanitizedBeforeCaret = stripAmountFormatting(beforeCaret);
        let nextValue = stripAmountFormatting(input.value);
        if (!allowNegative) nextValue = nextValue.replace(/-/g, '');
        const nextDisplay = formatAmountInput(nextValue);
        const caret = cursorAfterDigits(nextDisplay, (sanitizedBeforeCaret.match(/\d/g) || []).length, allowNegative && sanitizedBeforeCaret.startsWith('-'));
        onValueChange(nextValue);
        requestAnimationFrame(() => {
            const current = internalRef.current;
            if (current && document.activeElement === current) current.setSelectionRange(caret, caret);
        });
    };

    return <span className="amount-input-control">
        <input {...inputProps} ref={setRefs} type="text" inputMode="numeric" className={className} value={displayValue} onChange={updateValue} />
        {spokenAmount && <small className="amount-korean-reading" aria-live="polite" aria-atomic="true">{spokenAmount}</small>}
    </span>;
}
