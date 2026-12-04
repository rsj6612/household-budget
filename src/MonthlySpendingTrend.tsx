import { useMemo } from 'react';
import type { CSSProperties } from 'react';
import type { TransactionRecord } from './transactionRepository';
import { calculateDailySpending } from './monthlySpendingTrendData';

type Props = {
    transactions: readonly TransactionRecord[];
    month: string;
};

const currency = (amount: bigint) => new Intl.NumberFormat('ko-KR').format(amount);

export default function MonthlySpendingTrend({ transactions, month }: Props) {
    const dailyExpenses = useMemo(() => calculateDailySpending(transactions, month), [transactions, month]);
    const maxExpense = dailyExpenses.reduce((max, item) => item.amount > max ? item.amount : max, 0n);
    const activeDays = dailyExpenses.filter((item) => item.amount > 0n).length;
    const monthlyExpense = dailyExpenses.reduce((sum, item) => sum + item.amount, 0n);

    return <section className="monthly-trend-card" aria-labelledby="monthly-trend-title">
        <div className="monthly-trend-heading">
            <div><p className="eyebrow">DAILY SPENDING</p><h2 id="monthly-trend-title">날짜별 소비 지출</h2><p className="monthly-trend-description">선택한 달의 날짜별 소비 지출 합계 · 저축 납입 제외</p></div>
            <span>{activeDays ? `${activeDays}일 지출 기록` : '지출 기록 없음'}</span>
        </div>
        {activeDays ? <>
            <div className="monthly-trend-legend" aria-label="그래프 범례"><span><i className="has-spending" aria-hidden="true" />소비 지출 있음</span><span><i className="zero-spending" aria-hidden="true" />0원</span><span>최대 일 지출 {currency(maxExpense)}원</span></div>
            <div className="monthly-trend-chart" style={{ '--trend-days': dailyExpenses.length } as CSSProperties} role="list" aria-label={`${month} 날짜별 소비 지출, 일별 합계 ${currency(monthlyExpense)}원`}>
                {dailyExpenses.map(({ day, amount }) => {
                    const date = `${month}-${String(day).padStart(2, '0')}`;
                    const barHeight = amount === 0n || maxExpense === 0n ? 0 : Number((amount * 10000n) / maxExpense) / 100;
                    return <div className={`monthly-trend-day ${amount === 0n ? 'is-zero' : 'has-spending'}`} key={day} role="listitem" aria-label={`${date}: 소비 지출 ${currency(amount)}원`} title={`${date}: 소비 지출 ${currency(amount)}원`}>
                        <span className="monthly-trend-bar-track" aria-hidden="true"><span className="monthly-trend-bar" style={{ height: `${barHeight}%` }} />{amount === 0n && <span className="monthly-trend-zero-mark" />}</span>
                        <small aria-hidden="true">{day === 1 || day % 5 === 0 || day === dailyExpenses.length ? day : ''}</small>
                    </div>;
                })}
            </div>
        </> : <p className="monthly-trend-empty" role="status">표시할 소비 지출이 없습니다.</p>}
    </section>;
}
