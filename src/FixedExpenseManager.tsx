import { FormEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import AmountInput from './AmountInput';
import { fixedExpenseRepository } from './fixedExpenseRepository';
import { getNextRecurringDate, getRecurringDates } from './fixedExpenseUtils';
import type { FixedExpense, FixedExpenseInput, FixedExpenseTransactionSnapshot, Recurrence, RecurringType } from './fixedExpenseRepository';
import { stripAmountFormatting } from './amountFormatting';
import { transactionRepository } from './transactionRepository';
import type { TransactionRecord } from './transactionRepository';

type CategoryOption = { name: string; kind: 'income' | 'expense' };
type GenerationTotals = { income: bigint; expense: bigint; saving: bigint };
type Props = { month: string; categories: CategoryOption[]; onTransactionsCreated: (records: TransactionRecord[]) => void; revision?: number };
type PreviewOccurrence = { item: FixedExpense; date: string; status: 'pending' | 'completed' | 'preview'; transactionId?: string };

const currency = (amount: number | bigint) => new Intl.NumberFormat('ko-KR').format(amount);
const monthLabel = (month: string) => { const [year, number] = month.split('-').map(Number); return `${year}년 ${number}월`; };
const typeName = (type: RecurringType) => type === 'income' ? '고정 수입' : type === 'saving' ? '저축 계획' : '고정 지출';
const recurrenceName = (recurrence: Recurrence) => recurrence === 'weekly' ? '매주' : recurrence === 'yearly' ? '매년' : '매월';
const dateMonth = (date: string) => Number(date.slice(5, 7));
const todayKey = () => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`; };
const emptyInput = (categories: CategoryOption[], type: RecurringType = 'expense'): FixedExpenseInput => ({
    name: '', amount: 0, category: categories.find((item) => item.kind === (type === 'income' ? 'income' : 'expense'))?.name || (type === 'saving' ? '저축' : type === 'income' ? '급여' : '주거·공과금'),
    payment_method: '계좌이체', due_day: 1, memo: '', active: true, type, recurrence: 'monthly', start_date: `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-01`, due_month: new Date().getMonth() + 1,
});
const legacyKind = (item: FixedExpense): 'income' | 'expense' => item.type === 'income' ? 'income' : 'expense';

export default function FixedExpenseManager({ month, categories, onTransactionsCreated, revision = 0 }: Props) {
    const dataRevision = useRef(0);
    const [items, setItems] = useState<FixedExpense[]>([]);
    const [occurrences, setOccurrences] = useState<PreviewOccurrence[]>([]);
    const [form, setForm] = useState<FixedExpenseInput | null>(null);
    const [amountDraft, setAmountDraft] = useState('');
    const [editingId, setEditingId] = useState<string | null>(null);
    const [filterType, setFilterType] = useState<'all' | RecurringType>('all');
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [busy, setBusy] = useState(false);
    const [showTypeDialog, setShowTypeDialog] = useState(false);
    const [modalStage, setModalStage] = useState<'select' | 'form'>('select');
    const recurringDialogRef = useRef<HTMLElement>(null);
    const formScrollRef = useRef<HTMLDivElement>(null);
    const addButtonRef = useRef<HTMLButtonElement>(null);

    const refresh = async (requestRevision = dataRevision.current) => {
        const { items: next, generations } = await fixedExpenseRepository.loadAll(month);
        if (requestRevision !== dataRevision.current) return;
        setItems(next);
        const rows: PreviewOccurrence[] = [];
        next.filter((item) => item.active).forEach((item) => {
            getRecurringDates(item, month).forEach((date) => {
                const status = generations.find((entry) => entry.fixed_expense_id === item.id && (entry.occurrence_date || entry.snapshot.date) === date);
                rows.push({ item, date, status: status?.status || 'preview', transactionId: status?.transaction_id });
            });
        });
        rows.sort((left, right) => left.date.localeCompare(right.date) || left.item.name.localeCompare(right.item.name));
        setOccurrences(rows);
    };

    useEffect(() => {
        let active = true;
        const requestRevision = ++dataRevision.current;
        void refresh(requestRevision).then(() => { if (active && requestRevision === dataRevision.current) setError(''); }).catch((loadError: unknown) => { if (active && requestRevision === dataRevision.current) { setItems([]); setOccurrences([]); setError(loadError instanceof Error ? loadError.message : '정기 거래 정보를 불러오지 못했습니다.'); } });
        return () => { active = false; };
    }, [month, revision]);

    const visibleItems = useMemo(() => filterType === 'all' ? items : items.filter((item) => (item.type || 'expense') === filterType), [items, filterType]);
    const pendingOccurrences = useMemo(() => occurrences.filter((row) => row.status !== 'completed'), [occurrences]);
    const completedOccurrences = useMemo(() => occurrences.filter((row) => row.status === 'completed'), [occurrences]);
    const totals = useMemo(() => {
        return occurrences.reduce((result, row) => {
            const target = row.item.type === 'income' ? 'income' : row.item.type === 'saving' ? 'saving' : 'expense';
            result[target].expected += BigInt(row.item.amount);
            if (row.status === 'completed') result[target].confirmed += BigInt(row.item.amount);
            else result[target].preview += BigInt(row.item.amount);
            return result;
        }, {
            income: { expected: 0n, confirmed: 0n, preview: 0n },
            expense: { expected: 0n, confirmed: 0n, preview: 0n },
            saving: { expected: 0n, confirmed: 0n, preview: 0n },
        });
    }, [occurrences]);
    const nextOccurrence = occurrences[0];
    const today = todayKey();

    const resetFormScroll = () => { if (formScrollRef.current) formScrollRef.current.scrollTop = 0; };
    const openCreateMenu = () => { resetFormScroll(); setEditingId(null); setForm(null); setAmountDraft(''); setError(''); setNotice(''); setModalStage('select'); setShowTypeDialog(true); };
    const openCreate = (type: RecurringType) => { resetFormScroll(); setEditingId(null); setForm(emptyInput(categories, type)); setAmountDraft(''); setError(''); setNotice(''); setModalStage('form'); };
    const openEdit = (item: FixedExpense) => {
        resetFormScroll();
        setEditingId(item.id);
        setAmountDraft(String(item.amount));
        setForm({ name: item.name, amount: item.amount, category: item.category, payment_method: item.payment_method, due_day: item.due_day, memo: item.memo, active: item.active, type: item.type || 'expense', recurrence: item.recurrence || 'monthly', start_date: item.start_date || `${month}-01`, due_month: item.due_month || dateMonth(item.start_date || `${month}-01`) });
        setError('');
        setModalStage('form');
        setShowTypeDialog(true);
    };
    const closeFormModal = () => { if (busy) return; setShowTypeDialog(false); setForm(null); setEditingId(null); setError(''); };
    const chooseCreateType = (type: RecurringType) => openCreate(type);
    const returnToTypeSelection = () => { resetFormScroll(); setForm(null); setError(''); setModalStage('select'); };

    useLayoutEffect(() => {
        if (modalStage !== 'form' || !form) return;
        const scrollArea = formScrollRef.current;
        if (!scrollArea) return;
        scrollArea.scrollTop = 0;
        scrollArea.querySelector<HTMLElement>('input:not([type="checkbox"])')?.focus({ preventScroll: true });
        scrollArea.scrollTop = 0;
    }, [modalStage, form?.type, editingId]);

    useEffect(() => {
        if (!showTypeDialog) return;
        document.body.classList.add('modal-open');
        const dialog = recurringDialogRef.current;
        const focusableSelector = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)';
        const first = dialog?.querySelector<HTMLElement>(focusableSelector);
        first?.focus();
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') { event.preventDefault(); closeFormModal(); return; }
            if (event.key !== 'Tab' || !dialog) return;
            const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(focusableSelector));
            const firstFocusable = focusable[0];
            const lastFocusable = focusable[focusable.length - 1];
            if (event.shiftKey && document.activeElement === firstFocusable) { event.preventDefault(); lastFocusable?.focus(); }
            else if (!event.shiftKey && document.activeElement === lastFocusable) { event.preventDefault(); firstFocusable?.focus(); }
        };
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.body.classList.remove('modal-open');
            document.removeEventListener('keydown', onKeyDown);
            addButtonRef.current?.focus();
        };
    }, [showTypeDialog]);
    const saveItem = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (!form) return;
        const startDate = form.start_date || `${month}-01`;
        const data: FixedExpenseInput = { ...form, start_date: startDate, due_month: form.due_month || dateMonth(startDate), type: form.type || 'expense', recurrence: form.recurrence || 'monthly', name: form.name.trim(), amount: Number(stripAmountFormatting(amountDraft)), category: form.category.trim(), payment_method: form.payment_method.trim(), memo: form.memo.trim() };
        if (!data.name || !data.category || !data.payment_method) { setError('이름, 항목, 결제 수단을 입력해 주세요.'); return; }
        if (data.category.length > 24) { setError('항목 이름은 24자 이내여야 합니다. 항목을 확인해 주세요.'); return; }
        if (data.payment_method.length > 32) { setError('결제·입금 수단은 32자 이내로 입력해 주세요.'); return; }
        if (data.memo.length > 200) { setError('메모는 200자 이내로 입력해 주세요.'); return; }
        if (!Number.isSafeInteger(data.amount) || data.amount <= 0) { setError('금액은 0보다 큰 원 단위 정수여야 합니다.'); return; }
        const parsedStartDate = new Date(`${startDate}T00:00:00Z`);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || Number.isNaN(parsedStartDate.getTime()) || parsedStartDate.toISOString().slice(0, 10) !== startDate) { setError('올바른 시작일을 입력해 주세요.'); return; }
        if (!Number.isInteger(data.due_day) || data.due_day < 1 || data.due_day > 31 || !Number.isInteger(data.due_month) || data.due_month! < 1 || data.due_month! > 12) { setError('예정일 또는 연간 예정 월을 확인해 주세요.'); return; }
        if (busy) return;
        setBusy(true);
        try {
            if (editingId) await fixedExpenseRepository.updateOnline(editingId, data); else await fixedExpenseRepository.createOnline(data);
            await refresh();
            setShowTypeDialog(false); setForm(null); setEditingId(null); setError('');
            setNotice(editingId ? '정기 항목을 수정했습니다. 이미 생성된 거래 기록은 유지됩니다.' : '정기 항목을 저장했습니다. 거래는 미리보기 상태이며 아직 생성되지 않았습니다.');
        } catch (saveError) { setError(saveError instanceof Error ? saveError.message : '정기 항목을 저장하지 못했습니다.'); }
        finally { setBusy(false); }
    };
    const toggleActive = async (item: FixedExpense) => {
        try {
            const { id, created_at: _createdAt, updated_at: _updatedAt, ...rest } = item;
            await fixedExpenseRepository.updateOnline(id, { ...rest, type: item.type || 'expense', recurrence: item.recurrence || 'monthly', start_date: item.start_date || `${month}-01`, due_month: item.due_month || dateMonth(item.start_date || `${month}-01`), active: !item.active });
            await refresh(); setNotice(item.active ? `‘${item.name}’을(를) 비활성화했습니다.` : `‘${item.name}’을(를) 활성화했습니다.`); setError('');
        } catch (toggleError) { setError(toggleError instanceof Error ? toggleError.message : '상태를 변경하지 못했습니다.'); }
    };
    const deleteItem = async (item: FixedExpense) => {
        if (!window.confirm(`‘${item.name}’ 정기 항목을 삭제할까요? 생성된 거래 기록은 삭제되지 않습니다.`)) return;
        try { await fixedExpenseRepository.deleteOnline(item.id); await refresh(); setNotice('정기 항목을 삭제했습니다. 기존 거래 기록은 유지됩니다.'); setError(''); }
        catch (deleteError) { setError(deleteError instanceof Error ? deleteError.message : '정기 항목을 삭제하지 못했습니다.'); }
    };
    const generate = async () => {
        if (busy || pendingOccurrences.length === 0) return;
        const description = pendingOccurrences.map((row) => `${typeName(row.item.type || 'expense')} · ${row.item.name} · ${row.date} · ${currency(row.item.amount)}원${row.status === 'pending' ? ' · 저장 확인 후 안전하게 재시도' : ''}`).join('\n');
        const totals = pendingOccurrences.reduce<GenerationTotals>((sum, row) => { const type = row.item.type || 'expense'; sum[type] += BigInt(row.item.amount); return sum; }, { income: 0n, expense: 0n, saving: 0n });
        if (!window.confirm(`${monthLabel(month)} 정기 거래 ${pendingOccurrences.length}건을 생성합니다.\n수입 ${currency(totals.income)}원 · 소비 지출 ${currency(totals.expense)}원 · 저축 계획 ${currency(totals.saving)}원\n\n${description}\n\n저장할까요?`)) return;
        setBusy(true); setError(''); setNotice('');
        const created: TransactionRecord[] = [];
        const failures: string[] = [];
        const operationRevision = dataRevision.current;
        for (const row of pendingOccurrences) {
            const item = row.item;
            const kind = legacyKind(item);
            const snapshot: FixedExpenseTransactionSnapshot = {
                name: item.name, date: row.date, amount: item.amount, category: item.category, payment_method: item.payment_method,
                memo: [item.memo, item.type === 'saving' ? `정기 저축 계획 납입: ${item.name} (자산 이체 아님)` : `정기 ${item.type === 'income' ? '수입' : '지출'}: ${item.name}`].filter(Boolean).join(' · '), kind,
            };
            try {
                const existingReservation = await fixedExpenseRepository.generationStatusOnline(month, item.id, row.date);
                if (existingReservation?.status === 'completed') continue;
                const reservation = existingReservation || await fixedExpenseRepository.reserveGenerationOnline(month, item.id, snapshot, row.date);
                if (!reservation) continue;
                const record = await transactionRepository.create({ date: reservation.snapshot.date, amount: reservation.snapshot.amount, category: reservation.snapshot.category, payment_method: reservation.snapshot.payment_method, memo: reservation.snapshot.memo, kind: reservation.snapshot.kind || kind }, { idempotencyId: reservation.transaction_id });
                if (!created.some((existing) => existing.id === record.id)) created.push(record);
                await fixedExpenseRepository.markGeneratedOnline(month, item.id, reservation.transaction_id, row.date);
            } catch (generationError) {
                try {
                    const saved = await transactionRepository.list({ fromDate: `${month}-01`, toDate: `${month}-31` });
                    const existing = saved.find((record) => record.id === row.transactionId);
                    if (existing) { if (!created.some((record) => record.id === existing.id)) created.push(existing); await fixedExpenseRepository.markGeneratedOnline(month, item.id, existing.id, row.date); }
                    else failures.push(`${item.name} (${row.date}): ${generationError instanceof Error ? generationError.message : '저장 실패'}`);
                } catch { failures.push(`${item.name} (${row.date}): 거래 저장 결과를 확인하지 못했습니다.`); }
            }
        }
        if (created.length && operationRevision === dataRevision.current) onTransactionsCreated(created);
        try { await refresh(); } catch (refreshError) { failures.push(refreshError instanceof Error ? refreshError.message : '상태를 새로 불러오지 못했습니다.'); }
        if (failures.length) setError(`일부 항목 처리 실패: ${failures.join(' / ')}`);
        else if (created.length) setNotice(`${created.length}건을 거래에 반영했습니다. 저축은 계획 납입 기록이며 자산 이체를 의미하지 않습니다.`);
        else setNotice('생성할 항목이 없거나 이미 모두 생성되었습니다.');
        if (operationRevision === dataRevision.current) setBusy(false);
    };

    const generatedAmount = (type: RecurringType) => totals[type].confirmed;
    const previewAmount = (type: RecurringType) => totals[type].preview;

    return <section className="fixed-expense-card recurring-manager" aria-labelledby="fixed-expense-title">
        <header className="recurring-page-heading">
            <div className="recurring-page-title"><p className="eyebrow">RECURRING PLANS</p><h2 id="fixed-expense-title">정기 거래 관리</h2><p>정기적으로 반복되는 수입·지출·저축 계획을 한곳에서 관리합니다.</p></div>
            <button ref={addButtonRef} className="primary-button recurring-main-add" type="button" onClick={openCreateMenu}>정기 항목 추가</button>
        </header>
        <p className="recurring-notice"><span aria-hidden="true">i</span> 저장만으로 거래가 생성되지 않습니다. 생성은 확인 후 진행됩니다.</p>
        {error && <p className="fixed-expense-message error" role="alert">{error}</p>}{notice && <p className="fixed-expense-message" role="status">{notice}</p>}
        <div className="recurring-summary-grid" aria-label={`${monthLabel(month)} 정기 예정액`}>
            {([['income', '예상 수입', 'income'], ['expense', '예상 고정 지출', 'expense'], ['saving', '예상 저축 납입', 'saving']] as const).map(([type, label, tone]) => <article className={`recurring-summary-card ${tone}`} key={type}><small>{label}</small><strong>{currency(totals[type].expected)}<i>원</i></strong><div className="recurring-summary-breakdown"><span><b>생성 완료</b><strong>{currency(generatedAmount(type))}<i>원</i></strong></span><span><b>미리보기</b><strong>{currency(previewAmount(type))}<i>원</i></strong></span></div></article>)}
            <article className="recurring-summary-card next"><small>선택 월 미리보기의 가장 가까운 일정</small><strong>{nextOccurrence ? nextOccurrence.item.name : '예정 없음'}</strong><div className="recurring-next-meta"><span>{nextOccurrence ? typeName(nextOccurrence.item.type || 'expense') : '활성 일정 없음'}</span>{nextOccurrence ? <time dateTime={nextOccurrence.date}>{nextOccurrence.date}</time> : <span>거래 생성 여부는 반복 항목 목록에서 확인</span>}</div></article>
        </div>
        <div className="recurring-list-section">
            <div className="recurring-list-heading"><div><h3>등록 항목</h3><span>{visibleItems.length}건</span></div><div className="recurring-tabs" role="group" aria-label="정기 항목 유형 필터">{([['all', '전체'], ['expense', '고정 지출'], ['income', '고정 수입'], ['saving', '저축·적금']] as const).map(([value, label]) => <button key={value} type="button" className={filterType === value ? 'active' : ''} aria-pressed={filterType === value} onClick={() => setFilterType(value)}>{label}</button>)}</div></div>
            <div className="fixed-expense-list" aria-label="정기 항목 목록">{visibleItems.length ? visibleItems.map((item) => { const nextDate = getNextRecurringDate(item, today); const nextStatus = nextDate ? occurrences.find((row) => row.item.id === item.id && row.date === nextDate) : null; const overdue = occurrences.find((row) => row.item.id === item.id && row.date < today && row.status !== 'completed'); return <article className={`fixed-expense-row ${!item.active ? 'inactive' : ''}`} key={item.id}><div className="fixed-expense-info"><div className="fixed-expense-name"><strong>{item.name}</strong><span className={`fixed-expense-pill ${item.active ? 'active' : ''}`}>{item.active ? '활성' : '비활성'}</span><span className="recurring-type-pill">{typeName(item.type || 'expense')}</span></div><p>{recurrenceName(item.recurrence || 'monthly')} · 시작 {item.start_date || `${month}-01`} · {item.recurrence === 'weekly' ? ['월', '화', '수', '목', '금', '토', '일'][(item.due_day - 1) % 7] + '요일' : `${item.recurrence === 'yearly' ? `${item.due_month || dateMonth(item.start_date || `${month}-01`)}월 ` : ''}${item.due_day}일`} · {item.category} · {item.payment_method}{item.memo ? ` · ${item.memo}` : ''}</p><b>{currency(item.amount)}원 / {recurrenceName(item.recurrence || 'monthly')}</b><div className="recurring-item-next"><span>다음 예정일 <strong>{nextDate || '예정 없음'}</strong></span><span className={nextStatus?.status === 'completed' ? 'generated' : ''}>{!item.active ? '비활성' : nextDate ? nextStatus?.status === 'completed' ? '생성 완료' : nextStatus?.status === 'pending' ? '생성 확인 대기' : '미생성' : '예정 없음'}</span>{overdue && <span className="overdue-status">지난 일정 미생성 · {overdue.date}</span>}<small>반복 계획 기준 · 실제 거래는 월별 미리보기에서 확인</small></div></div><div className="fixed-expense-actions"><button type="button" onClick={() => openEdit(item)}>수정</button><button type="button" onClick={() => void toggleActive(item)}>{item.active ? '비활성화' : '활성화'}</button><button type="button" onClick={() => void deleteItem(item)}>삭제</button></div></article>; }) : <div className="recurring-empty"><span className="recurring-empty-mark" aria-hidden="true">↻</span><h4>{items.length ? '이 유형에 등록된 항목이 없습니다' : '등록된 정기 항목이 없습니다'}</h4><p>{items.length ? '다른 유형을 선택하거나 이 유형의 정기 항목을 추가해 보세요.' : '고정 수입, 월세·구독료 같은 지출, 저축·적금 납입 계획을 등록할 수 있습니다.'}</p></div>}</div>
            {showTypeDialog && <div className="recurring-type-backdrop fixed-recurring-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) closeFormModal(); }}>
                <section ref={recurringDialogRef} className={`recurring-type-dialog fixed-recurring-dialog ${modalStage === 'form' ? 'has-form' : ''}`} role="dialog" aria-modal="true" aria-labelledby="recurring-dialog-title" aria-describedby="recurring-dialog-description">
                    <header className="recurring-dialog-header">
                        <div className="recurring-dialog-heading">
                            {modalStage === 'form' && !editingId && <button type="button" className="recurring-dialog-back" onClick={returnToTypeSelection}>‹ <span>유형 선택</span></button>}
                            <div><p className="eyebrow">{editingId ? 'EDIT RECURRING ITEM' : modalStage === 'select' ? 'NEW RECURRING ITEM' : 'NEW RECURRING ITEM · 2단계'}</p><h2 id="recurring-dialog-title">{editingId ? '정기 항목 수정' : modalStage === 'select' ? '등록할 유형을 선택하세요' : `${typeName(form?.type || 'expense')} 추가`}</h2><p id="recurring-dialog-description">{modalStage === 'select' ? '유형을 선택하면 같은 창에서 반복 정보를 입력합니다.' : '필수 항목과 반복 일정을 입력해 저장하세요.'}</p></div>
                        </div>
                        <button type="button" className="close-button" aria-label="정기 항목 창 닫기" onClick={closeFormModal}>×</button>
                    </header>
                    {modalStage === 'select' ? <div className="recurring-type-options" role="group" aria-label="정기 항목 유형">
                        <button type="button" onClick={() => chooseCreateType('expense')}><strong>고정 지출</strong><span>월세, 공과금, 구독료</span></button>
                        <button type="button" onClick={() => chooseCreateType('income')}><strong>고정 수입</strong><span>급여, 연금 등 정기 수입</span></button>
                        <button type="button" onClick={() => chooseCreateType('saving')}><strong>저축·적금</strong><span>반복 저축 납입 계획</span></button>
                    </div> : form && <form className="fixed-expense-form recurring-form recurring-modal-form" onSubmit={saveItem}>
                        <div ref={formScrollRef} className="recurring-form-scroll">
                            <section className="recurring-form-group"><h3>항목 정보</h3><div className="fixed-expense-fields">
                                <label><span className="recurring-field-label">이름 <span className="required">*</span></span><input required maxLength={60} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="예: 급여, 월세, 적금" /></label>
                                <label><span className="recurring-field-label">금액 <span className="required">*</span></span><div className="recurring-amount-input"><AmountInput required aria-label="정기 항목 금액" value={amountDraft} onValueChange={setAmountDraft} placeholder="0" /><span className="amount-currency">원</span></div></label>
                                <label><span className="recurring-field-label">항목 <span className="required">*</span></span><select required value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })}>{(form.type === 'income' ? categories.filter((item) => item.kind === 'income') : categories.filter((item) => item.kind === 'expense')).map((item, index) => <option key={`${item.name}-${index}`} value={item.name}>{item.name}</option>)}{form.type === 'saving' && <option value="저축">저축</option>}</select></label>
                                <label><span className="recurring-field-label">결제·입금 수단 <span className="required">*</span></span><input required maxLength={32} value={form.payment_method} onChange={(event) => setForm({ ...form, payment_method: event.target.value })} placeholder="계좌이체" /><small>최대 32자</small></label>
                            </div></section>
                            <section className="recurring-form-group"><h3>반복 일정</h3><div className={`fixed-expense-fields recurring-schedule-fields ${form.recurrence === 'yearly' ? 'yearly' : ''}`}>
                                <label><span className="recurring-field-label">발생 주기</span><select value={form.recurrence} onChange={(event) => setForm({ ...form, recurrence: event.target.value as Recurrence })}><option value="weekly">매주</option><option value="monthly">매월</option><option value="yearly">매년</option></select></label>
                                <label><span className="recurring-field-label">시작일 <span className="required">*</span></span><input required type="date" value={form.start_date} onChange={(event) => setForm({ ...form, start_date: event.target.value })} /></label>
                                <label className="recurring-schedule-day"><span className="recurring-field-label">{form.recurrence === 'weekly' ? '요일 (시작일 기준)' : '예정일'}</span><select value={form.due_day} onChange={(event) => setForm({ ...form, due_day: Number(event.target.value) })}>{(form.recurrence === 'weekly' ? [1, 2, 3, 4, 5, 6, 7] : Array.from({ length: 31 }, (_, index) => index + 1)).map((day) => <option key={day} value={day}>{form.recurrence === 'weekly' ? ['월요일', '화요일', '수요일', '목요일', '금요일', '토요일', '일요일'][day - 1] : `${day}일`}</option>)}</select></label>
                                {form.recurrence === 'yearly' && <label><span className="recurring-field-label">매년 예정 월</span><select value={form.due_month} onChange={(event) => setForm({ ...form, due_month: Number(event.target.value) })}>{Array.from({ length: 12 }, (_, index) => index + 1).map((value) => <option key={value} value={value}>{value}월</option>)}</select></label>}
                            </div></section>
                            <section className="recurring-form-group recurring-form-options"><h3>상태 및 메모</h3><div className="recurring-form-meta"><label className="recurring-active-field"><span className="recurring-active-control"><input type="checkbox" checked={form.active} onChange={(event) => setForm({ ...form, active: event.target.checked })} /><span>활성 상태</span></span><small>활성 항목만 미리보기와 다음 예정일에 포함됩니다.</small></label><label className="recurring-memo-field">메모<input maxLength={200} value={form.memo} onChange={(event) => setForm({ ...form, memo: event.target.value })} placeholder="선택 입력" /><small>최대 200자</small></label></div></section>
                            {error && <p className="recurring-modal-error" role="alert">{error}</p>}
                        </div>
                        <footer className="recurring-modal-actions"><button className="budget-delete" type="button" disabled={busy} onClick={closeFormModal}>취소</button><button className="primary-button" type="submit" disabled={busy}>{busy ? '저장 중…' : editingId ? '수정 저장' : '항목 저장'}</button></footer>
                    </form>}
                    {modalStage === 'select' && <footer className="recurring-modal-actions select-actions"><button className="budget-delete" type="button" onClick={closeFormModal}>취소</button></footer>}
                </section>
            </div>}
            <section className="fixed-expense-preview recurring-preview" aria-labelledby="recurring-preview-title"><header className="recurring-preview-heading"><div><p className="eyebrow">MONTHLY OCCURRENCES</p><h3 id="recurring-preview-title">{monthLabel(month)} 반복 일정 미리보기</h3></div><div className="recurring-preview-stats"><span><small>미생성</small><strong>{pendingOccurrences.length}<i>건</i></strong><b>{currency(pendingOccurrences.reduce((sum, row) => sum + BigInt(row.item.amount), 0n))}원</b></span><span><small>생성 완료</small><strong>{completedOccurrences.length}<i>건</i></strong><b>{currency(completedOccurrences.reduce((sum, row) => sum + BigInt(row.item.amount), 0n))}원</b></span></div></header>{occurrences.length ? <div className="fixed-preview-list">{occurrences.map((row) => <div className={`fixed-preview-row recurring-preview-row ${row.status === 'completed' ? 'is-generated' : ''}`} key={`${row.item.id}-${row.date}`}><span>{row.item.name}<small>{typeName(row.item.type || 'expense')} · {row.status === 'completed' ? '거래 생성 완료' : row.status === 'pending' ? '저장 확인 필요' : '미리보기만'}</small></span><time dateTime={row.date}>{row.date}</time><b className={(row.item.type || 'expense') === 'income' ? 'income-text' : 'expense-text'}>{row.item.type === 'saving' ? '저축 ' : row.item.type === 'income' ? '+' : '−'}{currency(row.item.amount)}원</b></div>)}</div> : <div className="recurring-preview-empty"><p>{items.some((item) => item.active) ? `${monthLabel(month)}에 예정된 일정이 없습니다.` : '표시할 반복 일정이 없습니다.'}</p><span>정기 항목을 등록하면 이곳에서 예정일, 유형, 금액과 생성 상태를 확인할 수 있습니다.</span></div>}<footer className="fixed-expense-create-footer"><div className="recurring-generation-note"><span>미리보기는 거래 합계에 포함되지 않습니다.</span>{pendingOccurrences.length === 0 && <small>생성할 미리보기 항목이 없습니다.</small>}</div><button className="primary-button" type="button" disabled={busy || pendingOccurrences.length === 0} onClick={() => void generate()}>{busy ? '생성 중…' : '확인 후 미리보기 항목 생성'}</button></footer></section>
        </div>

    </section>;
}
