import type { FixedExpense, Recurrence } from './fixedExpenseRepository';

const monthLength = (year: number, month: number) => new Date(year, month, 0).getDate();
const dateKey = (year: number, month: number, day: number) => `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

export const getFixedExpenseDate = (month: string, dueDay: number): string => {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || Number(month.slice(0, 4)) < 1) throw new Error('생성 대상 월은 YYYY-MM 형식이어야 합니다.');
    if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) throw new Error('예정일은 1일부터 31일까지 선택해 주세요.');
    const [year, monthNumber] = month.split('-').map(Number);
    return `${month}-${String(Math.min(dueDay, monthLength(year, monthNumber))).padStart(2, '0')}`;
};

export const getRecurringDates = (item: FixedExpense, month: string): string[] => {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('조회 대상 월은 YYYY-MM 형식이어야 합니다.');
    const [year, monthNumber] = month.split('-').map(Number);
    const monthStart = `${month}-01`;
    const monthEnd = dateKey(year, monthNumber, monthLength(year, monthNumber));
    const startDate = item.start_date || `${month}-01`;
    const recurrence: Recurrence = item.recurrence || 'monthly';
    if (startDate > monthEnd) return [];
    if (recurrence === 'monthly' || recurrence === 'yearly') {
        if (recurrence === 'yearly' && Number(item.due_month || Number(startDate.slice(5, 7))) !== monthNumber) return [];
        const day = Number(item.due_day);
        const occurrence = dateKey(year, monthNumber, Math.min(day, monthLength(year, monthNumber)));
        return occurrence >= startDate && occurrence >= monthStart ? [occurrence] : [];
    }
    const lastDay = new Date(`${monthEnd}T00:00:00Z`);
    const millisecondsPerDay = 86400000;
    const firstEligibleDay = new Date(`${startDate > monthStart ? startDate : monthStart}T00:00:00Z`);
    const targetWeekday = Number(item.due_day) % 7;
    const weekdayOffset = (targetWeekday - firstEligibleDay.getUTCDay() + 7) % 7;
    let occurrence = new Date(firstEligibleDay.getTime() + weekdayOffset * millisecondsPerDay);
    const result: string[] = [];
    while (occurrence <= lastDay) {
        result.push(occurrence.toISOString().slice(0, 10));
        occurrence = new Date(occurrence.getTime() + 7 * millisecondsPerDay);
    }
    return result;
};

/** 로컬 달력 날짜 기준으로 오늘 이후 가장 가까운 반복 예정일을 반환합니다. */
export const getNextRecurringDate = (item: FixedExpense, today: string): string | null => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(today) || Number.isNaN(Date.parse(`${today}T00:00:00`))) throw new Error('기준 날짜가 올바르지 않습니다.');
    if (!item.active) return null;
    const startDate = item.start_date || `${today.slice(0, 7)}-01`;
    const firstMonth = startDate > today ? startDate.slice(0, 7) : today.slice(0, 7);
    const [firstYear, firstMonthNumber] = firstMonth.split('-').map(Number);
    for (let offset = 0; offset < 1200; offset += 1) {
        const monthIndex = firstYear * 12 + firstMonthNumber - 1 + offset;
        const year = Math.floor(monthIndex / 12);
        const month = monthIndex % 12 + 1;
        const monthKey = `${year}-${String(month).padStart(2, '0')}`;
        const next = getRecurringDates(item, monthKey).find((date) => date >= today);
        if (next) return next;
    }
    return null;
};
