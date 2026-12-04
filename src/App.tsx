import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AmountInput from './AmountInput';
import LocalDataBackupControls from './LocalDataBackupControls';
import { stripAmountFormatting } from './amountFormatting';
import FixedExpenseManager from './FixedExpenseManager';
import MonthlySpendingTrend from './MonthlySpendingTrend';
import type { CSSProperties } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase, supabaseConfigError } from './supabase';
import { transactionRepository, validateTransactionInput } from './transactionRepository';
import { budgetRepository } from './budgetRepository';
import { categoryBudgetRepository } from './categoryBudgetRepository';
import { calculateCategoryBudgetSummary, UNCLASSIFIED_CATEGORY } from './categoryBudgetSummary';
import type { TransactionInput, TransactionRecord } from './transactionRepository';
import { filterTransactions } from './transactionFilters';
import { calculateMonthlyTotals, isSavingTransaction } from './monthlySummary';
import { calculateTransactionSearchSummary } from './transactionSearchSummary';
import { calculateBudgetUsage } from './budgetSummary';
import { applyImportConflictPolicy, buildMigrationReview, importLocalMigration, loadServerSyncSnapshot, previewAccountBackup, previewBackupFiles } from './syncRepositories';
import type { ImportConflictPolicy, MigrationReview } from './syncRepositories';
import { createLocalBackup, parseLocalBackup } from './localDataBackup';

type Kind = 'income' | 'expense';
type Transaction = TransactionRecord;
type TransactionDraft = TransactionInput & { id?: string; user_id?: string; created_at?: string; updated_at?: string };
type Category = { id?: string; name: string; kind: Kind };
const DEMO_CATEGORIES_KEY = 'dalgeul.demo.categories.v1';
const FONT_SIZE_KEY = 'dalgeul.ui.font-size.v1';
const initialCategories: Category[] = [
    { name: '식비', kind: 'expense' }, { name: '교통', kind: 'expense' },
    { name: '주거·공과금', kind: 'expense' }, { name: '쇼핑', kind: 'expense' },
    { name: '의료', kind: 'expense' }, { name: '기타', kind: 'expense' },
    { name: '급여', kind: 'income' }, { name: '기타', kind: 'income' },
];
const today = new Date();
const dateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const currency = (amount: number | bigint) => new Intl.NumberFormat('ko-KR').format(amount);
const monthLabel = (date: Date) => `${date.getFullYear()}년 ${date.getMonth() + 1}월`;
const monthKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
const emptyTransaction = (date: string): TransactionInput => ({ date, kind: 'expense', amount: 0, category: '식비', payment_method: '카드', memo: '' });

type AppPage = 'calendar' | 'transactions' | 'monthly-summary' | 'budget' | 'fixed-expenses';
const pageDefinitions: Array<{ id: AppPage; label: string; icon: string }> = [
    { id: 'calendar', label: '달력', icon: '▦' },
    { id: 'transactions', label: '거래', icon: "<svg viewBox=\"0 0 24 24\" focusable=\"false\" aria-hidden=\"true\"><path d=\"M7 4.5h10v15l-2-1.4-3 1.4-3-1.4-2 1.4zM9.5 9h5M9.5 12h5M9.5 15h3\" /></svg>" },
    { id: 'monthly-summary', label: '월간 요약', icon: "<svg viewBox=\"0 0 24 24\" focusable=\"false\" aria-hidden=\"true\"><path d=\"M4.5 19.5h15M6.5 16v-5M12 16V6M17.5 16V9\" /></svg>" },
    { id: 'budget', label: '예산', icon: "<svg viewBox=\"0 0 24 24\" focusable=\"false\" aria-hidden=\"true\"><path d=\"M4.5 7.5h14a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A2.5 2.5 0 0 1 3 17V6a2 2 0 0 1 2-2h12M3 8h15M15.5 13h4\" /><circle cx=\"15.5\" cy=\"13\" r=\".6\" /></svg>" },
    { id: 'fixed-expenses', label: '정기 거래', icon: "<svg viewBox=\"0 0 24 24\" focusable=\"false\" aria-hidden=\"true\"><path d=\"M19 8a7.5 7.5 0 0 0-13-2L4 8M5 4v4h4M5 16a7.5 7.5 0 0 0 13 2l2-2M19 20v-4h-4\" /></svg>" },
];
const pagePath = (page: AppPage) => page === 'calendar' ? '/' : `/${page}`;
const pageFromPath = (pathname: string): AppPage | null => {
    if (pathname === '/' || pathname === '/dashboard' || pathname === '/calendar') return 'calendar';
    if (pathname === '/transactions') return 'transactions';
    if (pathname === '/monthly-summary') return 'monthly-summary';
    if (pathname === '/budget') return 'budget';
    if (pathname === '/fixed-expenses') return 'fixed-expenses';
    return null;
};

export default function App() {
    const [currentPage, setCurrentPage] = useState<AppPage>(() => pageFromPath(window.location.pathname) || 'calendar');
    const [invalidRoute, setInvalidRoute] = useState(() => pageFromPath(window.location.pathname) === null);
    const [session, setSession] = useState<Session | null>(null);
    const [authReady, setAuthReady] = useState(!supabase);
    const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
    const [authEmail, setAuthEmail] = useState('');
    const [authPassword, setAuthPassword] = useState('');
    const [authMessage, setAuthMessage] = useState('');
    const [authBusy, setAuthBusy] = useState(false);
    const [transactions, setTransactions] = useState<Transaction[]>([]);
    const [categories, setCategories] = useState<Category[]>(initialCategories);
    const [selectedDate, setSelectedDate] = useState(dateKey(today));
    const [visibleMonth, setVisibleMonth] = useState(new Date(today.getFullYear(), today.getMonth(), 1));
    const [editor, setEditor] = useState<TransactionDraft | null>(null);
    const [transactionAmountDraft, setTransactionAmountDraft] = useState('');
    const [loading, setLoading] = useState(false);
    const [savingTransaction, setSavingTransaction] = useState(false);
    const transactionSaveLock = useRef(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [budgetRecord, setBudgetRecord] = useState<{ month: string; amount: number | null } | null>(null);
    const [budgetError, setBudgetError] = useState('');
    const [budgetInput, setBudgetInput] = useState('');
    const [savingBudget, setSavingBudget] = useState(false);
    const [categoryBudgets, setCategoryBudgets] = useState<Record<string, number>>({});
    const [categoryBudgetError, setCategoryBudgetError] = useState('');
    const [categoryBudgetInput, setCategoryBudgetInput] = useState('');
    const [categoryBudgetCategory, setCategoryBudgetCategory] = useState('');
    const [editingCategoryBudget, setEditingCategoryBudget] = useState<string | null>(null);
    const [savingCategoryBudget, setSavingCategoryBudget] = useState(false);
    const categoryBudgetInputRef = useRef<HTMLInputElement>(null);
    const [query, setQuery] = useState('');
    const [filterCategory, setFilterCategory] = useState('all');
    const [filterKind, setFilterKind] = useState<'all' | Kind>('all');
    const [filterFromDate, setFilterFromDate] = useState('');
    const [filterToDate, setFilterToDate] = useState('');
    const [showCategories, setShowCategories] = useState(false);
    const [fixedExpenseRevision, setFixedExpenseRevision] = useState(0);
    const sessionUserIdRef = useRef<string | null>(null);
    const dataLoadRevision = useRef(0);
    const [migrationSources, setMigrationSources] = useState<Array<{ name: string; value: unknown }>>([]);
    const [migrationReview, setMigrationReview] = useState<MigrationReview | null>(null);
    const [migrationPolicy, setMigrationPolicy] = useState<ImportConflictPolicy | ''>('');
    const [migrationBusy, setMigrationBusy] = useState(false);
    const [migrationMessage, setMigrationMessage] = useState('');
    const [serverBackupMessage, setServerBackupMessage] = useState('');
    const [newCategory, setNewCategory] = useState('');
    const [fontAdjust, setFontAdjust] = useState(() => {
        const stored = localStorage.getItem(FONT_SIZE_KEY);
        if (stored === null) return 1;
        const saved = Number(stored);
        return Number.isFinite(saved) ? Math.max(0, Math.min(3, saved)) : 1;
    });
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [closingModal, setClosingModal] = useState(false);
    const modalCloseTimer = useRef<number | null>(null);
    const settingsButtonRef = useRef<HTMLButtonElement>(null);
    const settingsDialogRef = useRef<HTMLElement>(null);
    const settingsCloseRef = useRef<HTMLButtonElement>(null);
    const modalOpen = Boolean(editor || showCategories || settingsOpen);
    const closeModal = (close: () => void) => {
        if (modalCloseTimer.current !== null) window.clearTimeout(modalCloseTimer.current);
        setClosingModal(true);
        modalCloseTimer.current = window.setTimeout(() => {
            close();
            setClosingModal(false);
            modalCloseTimer.current = null;
        }, window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180);
    };
    const isDemo = !supabase && !supabaseConfigError;


    const navigateTo = (page: AppPage) => {
        const target = pagePath(page);
        if (window.location.pathname !== target) window.history.pushState({ page }, '', target);
        setCurrentPage(page);
        setInvalidRoute(false);
        window.scrollTo({ top: 0, behavior: 'auto' });
    };

    useEffect(() => {
        const handlePopState = () => {
            const page = pageFromPath(window.location.pathname);
            if (page) {
                setCurrentPage(page);
                setInvalidRoute(false);
            } else {
                setCurrentPage('calendar');
                setInvalidRoute(true);
                window.history.replaceState({ page: 'calendar' }, '', '/');
            }
        };
        if (!pageFromPath(window.location.pathname)) {
            window.history.replaceState({ page: 'calendar' }, '', '/');
        }
        window.addEventListener('popstate', handlePopState);
        return () => window.removeEventListener('popstate', handlePopState);
    }, []);

    useEffect(() => { localStorage.setItem(FONT_SIZE_KEY, String(fontAdjust)); }, [fontAdjust]);

    useEffect(() => {
        document.body.classList.toggle('modal-open', modalOpen);
        return () => document.body.classList.remove('modal-open');
    }, [modalOpen]);

    useEffect(() => () => {
        if (modalCloseTimer.current !== null) window.clearTimeout(modalCloseTimer.current);
    }, []);

    useEffect(() => {
        if (!settingsOpen) return;
        settingsCloseRef.current?.focus();
        const handleSettingsKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                closeModal(() => setSettingsOpen(false));
                return;
            }
            if (event.key !== 'Tab' || !settingsDialogRef.current) return;
            const focusable = settingsDialogRef.current.querySelectorAll<HTMLElement>('button:not(:disabled)');
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last?.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first?.focus();
            }
        };
        document.addEventListener('keydown', handleSettingsKeyDown);
        return () => {
            document.removeEventListener('keydown', handleSettingsKeyDown);
            settingsButtonRef.current?.focus();
        };
    }, [settingsOpen]);

    const activeMonthKey = monthKey(visibleMonth);
    useEffect(() => {
        let active = true;
        if (supabase && !session?.user.id) { setBudgetRecord(null); setBudgetInput(''); return () => { active = false; }; }
        const ownerAtStart = session?.user.id || null;
        void budgetRepository.getMonth(activeMonthKey).then((amount) => {
            if (!active || (supabase && ownerAtStart !== sessionUserIdRef.current)) return;
            setBudgetError('');
            setBudgetRecord({ month: activeMonthKey, amount });
            setBudgetInput(amount === null ? '' : String(amount));
        }).catch((budgetError: unknown) => {
            if (!active || (supabase && ownerAtStart !== sessionUserIdRef.current)) return;
            setBudgetRecord({ month: activeMonthKey, amount: null });
            setBudgetInput('');
            setBudgetError(budgetError instanceof Error ? budgetError.message : '월 예산을 불러오지 못했습니다.');
        });
        return () => { active = false; };
    }, [activeMonthKey, session?.user.id]);

    useEffect(() => {
        let active = true;
        if (supabase && !session?.user.id) { setCategoryBudgets({}); return () => { active = false; }; }
        const ownerAtStart = session?.user.id || null;
        void categoryBudgetRepository.getMonth(activeMonthKey).then((budgets) => {
            if (!active || (supabase && ownerAtStart !== sessionUserIdRef.current)) return;
            setCategoryBudgets(budgets);
            setCategoryBudgetError('');
            setCategoryBudgetCategory('');
            setCategoryBudgetInput('');
            setEditingCategoryBudget(null);
        }).catch((budgetError: unknown) => {
            if (!active || (supabase && ownerAtStart !== sessionUserIdRef.current)) return;
            setCategoryBudgets({});
            setCategoryBudgetError(budgetError instanceof Error ? budgetError.message : '카테고리 예산을 불러오지 못했습니다.');
        });
        return () => { active = false; };
    }, [activeMonthKey, session?.user.id]);

    useEffect(() => {
        if (!supabase) return;
        let active = true;
        supabase.auth.getSession().then(({ data, error: sessionError }) => {
            if (!active) return;
            if (sessionError) setAuthMessage(sessionError.message);
            sessionUserIdRef.current = data.session?.user.id || null;
            setSession(data.session); setAuthReady(true);
        }).catch((sessionError: unknown) => {
            if (!active) return;
            setAuthMessage(sessionError instanceof Error ? sessionError.message : '로그인 상태를 확인하지 못했습니다.');
            setAuthReady(true);
        });
        const { data: listener } = supabase.auth.onAuthStateChange((_event, current) => {
            const nextUserId = current?.user.id || null;
            if (sessionUserIdRef.current !== nextUserId) {
                sessionUserIdRef.current = nextUserId;
                dataLoadRevision.current += 1;
                setTransactions([]);
                setCategories(initialCategories);
                setBudgetRecord(null); setBudgetInput(''); setCategoryBudgets({});
                setSavingBudget(false); setSavingCategoryBudget(false); setSavingTransaction(false);
                setBudgetError(''); setCategoryBudgetError(''); setError(''); setNotice('');
                setMigrationSources([]); setMigrationReview(null); setMigrationPolicy(''); setMigrationMessage(''); setServerBackupMessage('');
                setEditor(null); setShowCategories(false); setFixedExpenseRevision((revision) => revision + 1);
            }
            setSession(current);
        });
        return () => { active = false; listener.subscription.unsubscribe(); };
    }, []);

    const loadData = useCallback(async () => {
        const revision = ++dataLoadRevision.current;
        const expectedUserId = session?.user.id;
        if (isDemo) {
            try {
                const stored = await transactionRepository.list();
                if (revision !== dataLoadRevision.current) return;
                setTransactions(stored);
                setError('');
            } catch (storeError) {
                if (revision !== dataLoadRevision.current) return;
                setTransactions([]);
                setError(storeError instanceof Error ? storeError.message : '거래 내역을 불러오지 못했습니다.');
            }
            try {
                const savedCategories = JSON.parse(localStorage.getItem(DEMO_CATEGORIES_KEY) || '[]') as Category[];
                if (revision === dataLoadRevision.current) setCategories([...initialCategories, ...savedCategories.filter((item) => !initialCategories.some((base) => base.name === item.name && base.kind === item.kind))]);
            } catch { if (revision === dataLoadRevision.current) setCategories(initialCategories); }
            return;
        }
        if (!session?.user) { setTransactions([]); setCategories(initialCategories); setLoading(false); return; }
        setLoading(true); setError('');
        try {
            const start = dateKey(new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1));
            const [transactionResult, categoryResult] = await Promise.all([
                transactionRepository.list({ fromDate: start, toDate: dateKey(new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + 1, 0)) }),
                supabase!.from('categories').select('id,name,kind').order('name'),
            ]);
            if (revision !== dataLoadRevision.current || expectedUserId !== session?.user.id) return;
            setTransactions(transactionResult);
            if (categoryResult.error) {
                if (!categoryResult.error.message.toLowerCase().includes('categories')) setError(`항목을 불러오지 못했습니다. ${categoryResult.error.message}`);
                setCategories(initialCategories);
            } else setCategories([...initialCategories, ...((categoryResult.data || []) as Category[]).filter((item) => !initialCategories.some((base) => base.name === item.name && base.kind === item.kind))]);
        } catch (loadError) {
            if (revision === dataLoadRevision.current) setError(loadError instanceof Error ? loadError.message : '거래 내역을 불러오지 못했습니다.');
        } finally {
            if (revision === dataLoadRevision.current) setLoading(false);
        }
    }, [isDemo, session?.user.id, visibleMonth]);

    useEffect(() => { void loadData(); }, [loadData]);

    const monthDays = useMemo(() => {
        const start = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1);
        const count = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + 1, 0).getDate();
        const cells: Array<{ date: Date; inMonth: boolean }> = [];
        for (let i = 0; i < start.getDay(); i++) cells.push({ date: new Date(start.getFullYear(), start.getMonth(), 1 - (start.getDay() - i)), inMonth: false });
        for (let d = 1; d <= count; d++) cells.push({ date: new Date(start.getFullYear(), start.getMonth(), d), inMonth: true });
        while (cells.length % 7) { const last = cells[cells.length - 1].date; cells.push({ date: new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1), inMonth: false }); }
        return cells;
    }, [visibleMonth]);
    const dateTransactions = useMemo(() => transactions.filter((item) => item.date === selectedDate), [transactions, selectedDate]);
    const selectedTotals = useMemo(() => dateTransactions.reduce((total, item) => { const amount = BigInt(item.amount); if (item.kind === 'income') total.income += amount; else if (isSavingTransaction(item)) total.saving += amount; else total.expense += amount; return total; }, { income: 0n, expense: 0n, saving: 0n }), [dateTransactions]);
    const selectedBalance = selectedTotals.income - selectedTotals.expense - selectedTotals.saving;
    const monthTransactions = useMemo(() => transactions.filter((item) => item.date.startsWith(`${visibleMonth.getFullYear()}-${String(visibleMonth.getMonth() + 1).padStart(2, '0')}`)), [transactions, visibleMonth]);
    const monthTotals = useMemo(() => calculateMonthlyTotals(monthTransactions), [monthTransactions, fixedExpenseRevision]);
    const activeBudget = budgetRecord?.month === activeMonthKey ? budgetRecord.amount : null;
    const budgetUsage = useMemo(() => activeBudget === null ? null : calculateBudgetUsage(monthTotals.expense, activeBudget), [activeBudget, monthTotals.expense]);
    const expenseByCategory = useMemo(() => monthTransactions.filter((item) => item.kind === 'expense' && !isSavingTransaction(item)).reduce<Record<string, bigint>>((result, item) => { result[item.category] = (result[item.category] || 0n) + BigInt(item.amount); return result; }, {}), [monthTransactions]);
    const monthExpenseCount = useMemo(() => monthTransactions.filter((item) => item.kind === 'expense' && !isSavingTransaction(item)).length, [monthTransactions]);
    const categoryBudgetSummary = useMemo(() => calculateCategoryBudgetSummary(monthTransactions, categoryBudgets, activeBudget), [monthTransactions, categoryBudgets, activeBudget]);
    const categoryExpenseMismatch = categoryBudgetSummary.expenseTotal !== monthTotals.expense;
    const expenseCategories = useMemo(() => {
        const names = new Set(categories.filter((item) => item.kind === 'expense').map((item) => item.name.trim()).filter(Boolean));
        monthTransactions.forEach((item) => { if (item.kind === 'expense' && !isSavingTransaction(item) && item.category.trim()) names.add(item.category.trim()); });
        Object.keys(categoryBudgets).forEach((name) => { if (name !== UNCLASSIFIED_CATEGORY) names.add(name); });
        if (monthTransactions.some((item) => item.kind === 'expense' && !isSavingTransaction(item) && !item.category.trim()) || Object.prototype.hasOwnProperty.call(categoryBudgets, UNCLASSIFIED_CATEGORY)) names.add(UNCLASSIFIED_CATEGORY);
        return [...names].sort((left, right) => left.localeCompare(right, 'ko'));
    }, [categories, monthTransactions, categoryBudgets]);
    const filteredTransactions = useMemo(() => filterTransactions(transactions, {
        selectedDate,
        scope: 'all-dates',
        fromDate: filterFromDate,
        toDate: filterToDate,
        category: filterCategory,
        kind: filterKind,
        query,
    }), [transactions, selectedDate, filterFromDate, filterToDate, filterCategory, filterKind, query]);
    const transactionSearchSummary = useMemo(() => calculateTransactionSearchSummary(filteredTransactions), [filteredTransactions]);
    const isFiltering = Boolean(query.trim() || filterCategory !== 'all' || filterKind !== 'all' || filterFromDate || filterToDate);
    const resetFilters = () => {
        setQuery('');
        setFilterCategory('all');
        setFilterKind('all');
        setFilterFromDate('');
        setFilterToDate('');
    };

    const authenticate = async (event: FormEvent) => {
        event.preventDefault(); if (!supabase) return;
        setAuthBusy(true); setAuthMessage('');
        const result = authMode === 'signup'
            ? await supabase.auth.signUp({ email: authEmail, password: authPassword })
            : await supabase.auth.signInWithPassword({ email: authEmail, password: authPassword });
        setAuthBusy(false);
        if (result.error) setAuthMessage(result.error.message);
        else if (authMode === 'signup' && !result.data.session) setAuthMessage('가입 확인 메일을 보냈습니다. 이메일의 링크를 확인해 주세요.');
        else setAuthMessage('로그인되었습니다.');
    };

    const openTransactionEditor = (draft: TransactionDraft) => {
        setTransactionAmountDraft(draft.id ? String(draft.amount) : '');
        setEditor(draft);
    };

    const persistBudget = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const ownerAtStart = session?.user.id || null;
        const value = stripAmountFormatting(budgetInput).trim();
        if (!/^\d+$/.test(value)) { setError('예산은 0원 이상의 원 단위 정수로 입력해 주세요.'); return; }
        const amount = Number(value);
        if (!Number.isSafeInteger(amount) || amount < 0) { setError('예산은 0원 이상의 원 단위 정수로 입력해 주세요.'); return; }
        setSavingBudget(true);
        setError('');
        try {
            await budgetRepository.setMonth(activeMonthKey, amount);
            if (supabase && ownerAtStart !== sessionUserIdRef.current) return;
            setBudgetRecord({ month: activeMonthKey, amount });
            setBudgetInput(String(amount));
            setNotice(`${monthLabel(visibleMonth)} 예산을 저장했습니다.`);
        } catch (budgetError) {
            setError(budgetError instanceof Error ? budgetError.message : '예산을 저장하지 못했습니다.');
        } finally {
            setSavingBudget(false);
        }
    };

    const deleteBudget = async () => {
        if (!window.confirm(`${monthLabel(visibleMonth)} 예산을 삭제할까요?`)) return;
        const ownerAtStart = session?.user.id || null;
        setError('');
        try {
            await budgetRepository.deleteMonth(activeMonthKey);
            if (supabase && ownerAtStart !== sessionUserIdRef.current) return;
            setBudgetRecord({ month: activeMonthKey, amount: null });
            setBudgetInput('');
            setNotice(`${monthLabel(visibleMonth)} 예산을 삭제했습니다.`);
        } catch (budgetError) {
            setError(budgetError instanceof Error ? budgetError.message : '예산을 삭제하지 못했습니다.');
        }
    };

    const refreshCategoryBudgets = async () => {
        const ownerAtStart = session?.user.id || null;
        try {
            const next = await categoryBudgetRepository.getMonth(activeMonthKey);
            if (supabase && ownerAtStart !== sessionUserIdRef.current) return;
            setCategoryBudgets(next);
            setCategoryBudgetError('');
        } catch (loadError) {
            if (supabase && ownerAtStart !== sessionUserIdRef.current) return;
            setCategoryBudgetError(loadError instanceof Error ? loadError.message : '카테고리 예산을 새로 불러오지 못했습니다.');
        }
    };
    const removeCategoryBudget = async (category: string) => {
        try {
            await categoryBudgetRepository.deleteCategory(activeMonthKey, category);
            await refreshCategoryBudgets();
            if (editingCategoryBudget === category) { setEditingCategoryBudget(null); setCategoryBudgetInput(''); setCategoryBudgetCategory(''); }
        } catch (saveError) { setCategoryBudgetError(saveError instanceof Error ? saveError.message : '카테고리 예산을 삭제하지 못했습니다.'); }
    };
    const exportLocalBackup = () => {
        try {
            const blob = new Blob([JSON.stringify(createLocalBackup(), null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = `dalgeul-local-backup-${new Date().toISOString().slice(0, 10)}.json`;
            link.click();
            window.setTimeout(() => URL.revokeObjectURL(url), 1000);
            setMigrationMessage('현재 이 브라우저의 로컬 데이터만 별도 JSON으로 내보냈습니다. 다른 기기의 자료는 해당 기기에서 각각 백업하세요.');
        } catch (backupError) { setMigrationMessage(backupError instanceof Error ? backupError.message : '로컬 백업을 만들지 못했습니다.'); }
    };
    const exportServerBackup = async () => {
        if (!supabase) return;
        setServerBackupMessage('서버 백업을 준비하고 있습니다…');
        try {
            const data = await previewAccountBackup();
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = `dalgeul-account-backup-${new Date().toISOString().slice(0, 10)}.json`;
            link.click();
            window.setTimeout(() => URL.revokeObjectURL(url), 1000);
            setServerBackupMessage('로그인 계정의 서버 데이터를 JSON으로 내보냈습니다. 개인정보가 포함된 파일을 안전한 위치에 보관하세요.');
        } catch (backupError) { setServerBackupMessage(backupError instanceof Error ? backupError.message : '서버 백업을 만들지 못했습니다.'); }
    };
    const readMigrationFiles = async (event: ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(event.currentTarget.files || []);
        event.currentTarget.value = '';
        try {
            const next = await Promise.all(files.map(async (file, index) => {
                if (file.size > 20 * 1024 * 1024) throw new Error(`${file.name}: 백업 파일은 20MB 이하만 선택할 수 있습니다.`);
                const text = await file.text();
                return { name: `${file.name} (${Date.now()}-${index})`, value: parseLocalBackup(JSON.parse(text)) };
            }));
            setMigrationSources((current) => [...current, ...next]);
            setMigrationReview(null); setMigrationPolicy('');
            setMigrationMessage(`${next.length}개 백업 파일을 읽고 검증했습니다. 원본 파일은 변경하지 않았습니다.`);
        } catch (readError) { setMigrationMessage(readError instanceof Error ? readError.message : '백업 파일을 읽지 못했습니다.'); }
    };
    const removeMigrationSource = (name: string) => { setMigrationSources((current) => current.filter((source) => source.name !== name)); setMigrationReview(null); setMigrationPolicy(''); };
    const showLocalMigrationPreview = async () => {
        try {
            const local = previewBackupFiles(migrationSources);
            const server = await loadServerSyncSnapshot();
            setMigrationReview(buildMigrationReview(local, server)); setMigrationPolicy('');
            setMigrationMessage('미리보기는 로컬과 서버 데이터를 읽기만 합니다. 서버 쓰기는 충돌 방식을 선택하고 명시적으로 확인한 뒤 실행됩니다.');
        } catch (previewError) { setMigrationMessage(previewError instanceof Error ? previewError.message : '가져오기 미리보기를 만들지 못했습니다.'); }
    };
    const confirmLocalMigration = async () => {
        if (!migrationReview || !migrationPolicy) return;
        const selected = applyImportConflictPolicy(migrationReview, migrationPolicy);
        const accepted = window.confirm(`서버 충돌 ${migrationReview.serverConflicts.length}건, 로컬 파일 간 충돌 ${migrationReview.conflicts.length}건에 대해 ‘${migrationPolicy === 'keep-server' ? '기존 서버 값 유지' : '선택한 로컬 값 적용'}’을 선택했습니다. 중복 동일 항목 ${migrationReview.exactDuplicates + migrationReview.exactServerDuplicates}건은 추가하지 않습니다. 예산/정기 데이터만 원자적으로 가져옵니다. 진행할까요?`);
        if (!accepted) return;
        setMigrationBusy(true); setMigrationMessage('');
        try {
            await importLocalMigration(selected, migrationPolicy);
            setMigrationMessage('가져오기가 완료되었습니다. 거래·카테고리 및 모든 원본 로컬 자료는 유지했습니다.');
            setMigrationReview(null);
            setFixedExpenseRevision((revision) => revision + 1);
        } catch (importError) { setMigrationMessage(importError instanceof Error ? importError.message : '가져오기에 실패했습니다. 원본 자료는 보존했습니다.'); }
        finally { setMigrationBusy(false); }
    };

    const saveCategoryBudget = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const ownerAtStart = session?.user.id || null;
        const amountText = stripAmountFormatting(categoryBudgetInput).trim();
        if (!categoryBudgetCategory || !/^\d+$/.test(amountText)) { setCategoryBudgetError('카테고리와 0원 이상의 예산을 입력해 주세요.'); return; }
        const amount = Number(amountText);
        if (!Number.isSafeInteger(amount)) { setCategoryBudgetError('예산은 안전한 원 단위 정수로 입력해 주세요.'); return; }
        setSavingCategoryBudget(true);
        try {
            await categoryBudgetRepository.setCategory(activeMonthKey, categoryBudgetCategory, amount);
            if (supabase && ownerAtStart !== sessionUserIdRef.current) return;
            await refreshCategoryBudgets();
            setCategoryBudgetInput(''); setCategoryBudgetCategory(''); setEditingCategoryBudget(null);
        } catch (saveError) { if (!supabase || ownerAtStart === sessionUserIdRef.current) setCategoryBudgetError(saveError instanceof Error ? saveError.message : '카테고리 예산을 저장하지 못했습니다.'); }
        finally { setSavingCategoryBudget(false); }
    };

    const persistTransaction = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (!editor || transactionSaveLock.current) return;
        const ownerAtStart = session?.user.id || null;
        const amountValue = stripAmountFormatting(transactionAmountDraft);
        const amount = Number(amountValue);
        const parsedDate = new Date(`${editor.date}T00:00:00`);
        if (!editor.date || Number.isNaN(parsedDate.getTime()) || dateKey(parsedDate) !== editor.date) { setError('올바른 거래 날짜를 선택해 주세요.'); return; }
        if (editor.kind !== 'income' && editor.kind !== 'expense') { setError('수입 또는 지출 구분을 선택해 주세요.'); return; }
        if (!Number.isSafeInteger(amount) || amount <= 0) { setError('금액은 0보다 큰 원 단위 정수로 입력해 주세요.'); return; }
        if (!editor.category.trim()) { setError('거래 항목을 선택해 주세요.'); return; }
        try {
            validateTransactionInput({ date: editor.date, kind: editor.kind, amount, category: editor.category.trim(), payment_method: editor.payment_method.trim(), memo: editor.memo.trim() });
        } catch (validationError) {
            setError(validationError instanceof Error ? validationError.message : '입력 길이를 확인해 주세요.');
            return;
        }
        transactionSaveLock.current = true;
        setSavingTransaction(true);
        setError(''); setNotice('');
        try {
            const payload = {
                date: editor.date,
                kind: editor.kind,
                amount,
                category: editor.category.trim(),
                payment_method: editor.payment_method,
                memo: editor.memo.trim(),
            };
            const savedTransaction = editor.id
                ? await transactionRepository.update(editor.id, payload)
                : await transactionRepository.create(payload);
            if (supabase && ownerAtStart !== sessionUserIdRef.current) return;
            setTransactions((current) => editor.id
                ? current.map((item) => item.id === editor.id ? savedTransaction : item)
                : [...current, savedTransaction]);
            setNotice(isDemo ? '거래를 이 브라우저에 저장했습니다.' : '거래를 안전하게 저장했습니다.');
            setSelectedDate(editor.date);
            setVisibleMonth(new Date(`${editor.date}T00:00:00`));
            setEditor(null);
        } catch (saveError) {
            setError(saveError instanceof Error ? `저장하지 못했습니다. ${saveError.message}` : '거래를 저장하지 못했습니다. 입력 내용을 확인해 주세요.');
        } finally {
            transactionSaveLock.current = false;
            setSavingTransaction(false);
        }
    };

    const deleteTransaction = async (transaction: Transaction) => {
        if (!window.confirm(`${transaction.category} ${currency(Number(transaction.amount))}원을 삭제할까요?`)) return;
        const ownerAtStart = session?.user.id || null;
        setError('');
        try {
            await transactionRepository.delete(transaction.id);
            if (supabase && ownerAtStart !== sessionUserIdRef.current) return;
            setTransactions((current) => current.filter((item) => item.id !== transaction.id));
        } catch (deleteError) {
            setError(deleteError instanceof Error ? `삭제하지 못했습니다. ${deleteError.message}` : '거래를 삭제하지 못했습니다.');
            return;
        }
        setNotice('거래를 삭제했습니다.');
    };

    const addCategory = async (event: FormEvent) => {
        event.preventDefault(); const name = newCategory.trim(); if (!name) return;
        const ownerAtStart = session?.user.id || null;
        if (name.length > 24) { setError('항목 이름은 24자 이내로 입력해 주세요.'); return; }
        const kind = editor?.kind || 'expense';
        if (categories.some((item) => item.kind === kind && item.name === name)) { setError('같은 이름의 항목이 이미 있습니다.'); return; }
        if (isDemo) {
            const custom = [...categories.filter((item) => !initialCategories.some((base) => base.name === item.name && base.kind === item.kind)), { name, kind }];
            localStorage.setItem(DEMO_CATEGORIES_KEY, JSON.stringify(custom)); setCategories([...initialCategories, ...custom]);
        } else {
            const result = await supabase!.from('categories').insert({ user_id: ownerAtStart, name, kind }).select('id,name,kind').single();
            if (result.error) { if (ownerAtStart === sessionUserIdRef.current) setError(`항목을 추가하지 못했습니다. ${result.error.message}`); return; }
            if (ownerAtStart !== sessionUserIdRef.current) return;
            setCategories((current) => [...current, result.data as Category]);
        }
        if (editor) setEditor({ ...editor, category: name }); setNewCategory(''); setError(''); setNotice(`‘${name}’ 항목을 추가했습니다.`);
    };

    const changeMonth = (offset: number) => { setVisibleMonth(new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + offset, 1)); };
    const chooseDate = (date: Date) => {
        const key = dateKey(date);
        setSelectedDate(key);
        setEditor(null);
        setError('');
        if (date.getMonth() !== visibleMonth.getMonth() || date.getFullYear() !== visibleMonth.getFullYear()) {
            setVisibleMonth(new Date(date.getFullYear(), date.getMonth(), 1));
        }
    };

    if (supabaseConfigError) return <main className="loading-page" role="alert">{supabaseConfigError}</main>;
    if (supabase && authReady && !session) return <main className="auth-page"><section className="auth-card"><a className="brand" href="#home" aria-label="가계부"><span className="brand-mark" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><rect x="5" y="3.5" width="14" height="17" rx="2" /><path d="M9 3.5v17M12 8h4M12 12h4M12 16h4" /></svg></span><span>가계부</span></a><p className="eyebrow">가계부</p><h1>{authMode === 'login' ? '다시 만났네요.' : '첫 기록을 시작해요.'}</h1><p className="auth-description">나의 수입과 지출을 간편하게 기록해 보세요.</p><form onSubmit={authenticate}><label>이메일 주소<input type="email" required autoComplete="email" value={authEmail} onChange={(event) => setAuthEmail(event.target.value)} placeholder="you@example.com" /></label><label>비밀번호<input type="password" required minLength={6} autoComplete={authMode === 'login' ? 'current-password' : 'new-password'} value={authPassword} onChange={(event) => setAuthPassword(event.target.value)} placeholder="6자 이상 입력" /></label><button className="primary-button wide" disabled={authBusy}>{authBusy ? '확인 중…' : authMode === 'login' ? '로그인' : '계정 만들기'}</button></form>{authMessage && <p className="inline-message" role="status">{authMessage}</p>}<button className="text-button auth-switch" onClick={() => { setAuthMode(authMode === 'login' ? 'signup' : 'login'); setAuthMessage(''); }}>{authMode === 'login' ? '처음이신가요? 회원가입' : '이미 계정이 있나요? 로그인'}</button><p className="auth-footnote">암호화된 연결과 사용자별 데이터 접근 정책으로 개인 기록을 보호합니다.</p></section></main>;
    if (supabase && !authReady) return <main className="loading-page" role="status">계정 정보를 확인하고 있어요…</main>;


    return <main className={`app-shell page-${currentPage}`} style={{ '--font-adjust': `${fontAdjust}px` } as CSSProperties}>
        <aside className="app-sidebar" aria-label="주요 메뉴"><a className="app-brand" href="/" aria-label="가계부 홈" onClick={(event) => { event.preventDefault(); navigateTo('calendar'); }}><span className="brand-mark" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><rect x="5" y="3.5" width="14" height="17" rx="2" /><path d="M9 3.5v17M12 8h4M12 12h4M12 16h4" /></svg></span><span>가계부</span></a><nav className="side-nav">{pageDefinitions.map((page) => <a key={page.id} href={pagePath(page.id)} className={currentPage === page.id ? 'active' : ''} aria-current={currentPage === page.id ? 'page' : undefined} onClick={(event) => { event.preventDefault(); navigateTo(page.id); }}>{page.id === 'calendar' ? <span aria-hidden="true">{page.icon}</span> : <span className="nav-icon" aria-hidden="true" dangerouslySetInnerHTML={{ __html: page.icon }} />}<span className="nav-label">{page.label}</span></a>)}</nav><button ref={settingsButtonRef} type="button" className="settings-trigger" aria-label="설정" onClick={() => setSettingsOpen(true)}><span className="settings-icon" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><path d="M10 3.8h4l.6 2a6.5 6.5 0 0 1 1.5.9l2-.6 2 3.5-1.4 1.6a6.5 6.5 0 0 1 0 1.8l1.4 1.6-2 3.5-2-.6a6.5 6.5 0 0 1-1.5.9l-.6 2h-4l-.6-2a6.5 6.5 0 0 1-1.5-.9l-2 .6-2-3.5 1.4-1.6a6.5 6.5 0 0 1 0-1.8L3.9 9.6l2-3.5 2 .6a6.5 6.5 0 0 1 1.5-.9z" /><circle cx="12" cy="12" r="2.5" /></svg></span><span>설정</span></button><div className="sidebar-footer">{!isDemo && <div className="top-actions"><span className="user-email">{session?.user.email}</span><button className="text-button" onClick={() => { void supabase!.auth.signOut(); }}>로그아웃</button></div>}</div></aside>
        <div className="app-main-content" key={currentPage}>
            {invalidRoute && <div className="route-notice" role="status">요청한 화면을 찾지 못해 달력으로 이동했습니다.</div>}
            {currentPage === 'calendar' && <div className="workspace"><section className="calendar-card" aria-label="월별 달력"><div className="calendar-heading"><div><p className="eyebrow">달력</p><h2>{monthLabel(visibleMonth)}</h2></div><div className="calendar-nav"><button aria-label="이전 달" onClick={() => changeMonth(-1)}>‹</button><button className="today-button" onClick={() => { setVisibleMonth(new Date(today.getFullYear(), today.getMonth(), 1)); setSelectedDate(dateKey(today)); setEditor(null); }}>오늘</button><button aria-label="다음 달" onClick={() => changeMonth(1)}>›</button></div></div><div className="calendar-grid" role="grid" aria-label={monthLabel(visibleMonth)}>{['일', '월', '화', '수', '목', '금', '토'].map((day, index) => <div className={`weekday ${index === 0 ? 'sunday' : ''} ${index === 6 ? 'saturday' : ''}`} role="columnheader" key={day}>{day}</div>)}{monthDays.map(({ date, inMonth }) => { const key = dateKey(date); const dayItems = transactions.filter((item) => item.date === key); const income = dayItems.filter((item) => item.kind === 'income').reduce((sum, item) => sum + Number(item.amount), 0); const expense = dayItems.filter((item) => item.kind === 'expense' && !isSavingTransaction(item)).reduce((sum, item) => sum + Number(item.amount), 0); const saving = dayItems.filter((item) => item.kind === 'expense' && isSavingTransaction(item)).reduce((sum, item) => sum + Number(item.amount), 0); return <button key={key} role="gridcell" aria-selected={selectedDate === key} aria-label={`${key}${income ? `, 수입 ${currency(income)}원` : ''}${expense ? `, 소비 지출 ${currency(expense)}원` : ''}${saving ? `, 저축 계획 납입 ${currency(saving)}원` : ''}`} className={`day-cell ${!inMonth ? 'outside' : ''} ${selectedDate === key ? 'selected' : ''} ${key === dateKey(today) ? 'is-today' : ''}`} onClick={() => chooseDate(date)}><span className={`day-number ${date.getDay() === 0 ? 'sunday' : ''} ${date.getDay() === 6 ? 'saturday' : ''}`}>{date.getDate()}</span>{dayItems.length > 0 && <span className="day-totals"><small className="income-text">{income > 0 ? `+${currency(income)}` : ''}</small><small className="expense-text">{expense > 0 ? `−${currency(expense)}` : ''}{saving > 0 ? ` · 저축 ${currency(saving)}` : ''}</small></span>}</button>; })}</div><div className="calendar-legend"><span><i className="legend-income" />수입</span><span><i className="legend-expense" />지출</span></div></section><section className="day-panel"><div className="day-panel-heading"><div><p className="eyebrow">선택한 날짜</p><h2>{new Date(`${selectedDate}T00:00:00`).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' })}</h2></div><button className="add-button day-add-button" type="button" onClick={() => { openTransactionEditor(emptyTransaction(selectedDate)); setError(''); }}>거래 추가</button></div><div className="daily-summary"><div className="daily-totals" aria-label="선택 날짜 수입, 소비 지출 및 저축 계획 요약"><div><small>수입</small><b className="income-text">{currency(selectedTotals.income)}<i>원</i></b></div><div><small>소비 지출</small><b className="expense-text">{currency(selectedTotals.expense)}<i>원</i></b></div><div><small>저축 계획</small><b className="saving-text">{currency(selectedTotals.saving)}<i>원</i></b></div></div><div className={selectedBalance < 0 ? 'daily-balance is-negative' : 'daily-balance'} aria-label={`잔액 ${selectedBalance < 0 ? '마이너스 ' : ''}${currency(selectedBalance < 0n ? -selectedBalance : selectedBalance)}원`}><small>잔액</small><b>{selectedBalance < 0 ? '−' : ''}{currency(selectedBalance < 0n ? -selectedBalance : selectedBalance)}<i>원</i></b></div></div><div className={`transaction-list ${!loading && dateTransactions.length === 0 ? 'is-empty' : ''}`} aria-live="polite">{loading ? <div className="empty-state"><span className="empty-symbol">◌</span><p>거래 내역을 불러오고 있어요…</p></div> : dateTransactions.length ? dateTransactions.map((item) => <article className="transaction-row" key={item.id}><span className={`transaction-icon ${item.kind}`} aria-hidden="true">{item.kind === 'income' ? '↗' : '↘'}</span><div className="transaction-info"><div><strong>{item.category}</strong><span className={`kind-label ${item.kind === 'income' ? 'income-text' : 'expense-text'}`}>{isSavingTransaction(item) ? '저축 계획 납입' : item.kind === 'income' ? '수입' : '소비 지출'}</span></div><p>{item.payment_method}{item.memo ? ` · ${item.memo}` : ''}</p></div><strong className={`transaction-amount ${item.kind === 'income' ? 'income-text' : 'expense-text'}`}>{item.kind === 'income' ? '+' : '−'}{currency(Number(item.amount))}<i>원</i></strong><div className="row-actions"><button aria-label={`${item.category} 거래 수정`} onClick={() => { openTransactionEditor({ ...item }); setError(''); }}>수정</button><button aria-label={`${item.category} 거래 삭제`} onClick={() => void deleteTransaction(item)}>삭제</button></div></article>) : <div className="empty-state"><p>이 날짜에는 거래가 없습니다.</p></div>}</div></section></div>}
            {currentPage === 'transactions' && <section className="transaction-page-heading"><p>저장된 거래를 검색하고, 거래를 수정하거나 삭제할 수 있습니다.</p></section>}
            {currentPage === 'monthly-summary' && <><section className="monthly-summary monthly-summary-page" aria-label={`${monthLabel(visibleMonth)} 요약`}><div className="month-page-nav"><button type="button" aria-label="이전 달" onClick={() => changeMonth(-1)}>‹</button><strong>{monthLabel(visibleMonth)}</strong><button type="button" aria-label="다음 달" onClick={() => changeMonth(1)}>›</button><button type="button" className="today-button" onClick={() => setVisibleMonth(new Date(today.getFullYear(), today.getMonth(), 1))}>이번 달</button></div><div className="summary-heading"><div><p className="eyebrow">MONTHLY OVERVIEW</p><h2>{monthLabel(visibleMonth)} 요약</h2></div><button className="manage-categories" onClick={() => setShowCategories(true)}>항목 관리 <span aria-hidden="true">↗</span></button></div><div className="summary-cards"><article className="summary-card income-card"><span className="summary-icon" aria-hidden="true">↗</span><div><small>이번 달 수입</small><strong><span className="kind-label income-text">수입</span> {currency(monthTotals.income)}<i>원</i></strong></div></article><article className="summary-card expense-card"><span className="summary-icon" aria-hidden="true">↘</span><div><small>이번 달 소비 지출</small><strong><span className="kind-label expense-text">지출</span> {currency(monthTotals.expense)}<i>원</i></strong></div></article><article className="summary-card balance-card"><span className="summary-icon" aria-hidden="true">＝</span><div><small>저축 계획 납입</small><strong className="saving-text">{currency(monthTotals.saving)}<i>원</i></strong></div></article></div>{monthTransactions.length === 0 && <p className="monthly-empty-note" role="status">이 달에는 거래가 없어 합계를 0원으로 표시합니다.</p>}</section><section className={`monthly-budget-overview ${budgetUsage?.over ? 'is-over' : ''}`} aria-labelledby="monthly-budget-overview-title"><div className="monthly-budget-overview-heading"><div><p className="eyebrow">BUDGET STATUS</p><h2 id="monthly-budget-overview-title">월 예산 대비 소비</h2></div><button type="button" className="text-button" onClick={() => navigateTo('budget')}>예산 관리 <span aria-hidden="true">↗</span></button></div>{activeBudget === null ? <div className="monthly-budget-unset"><p>이번 달 예산 미설정</p><span>예산을 설정하면 실제 소비 지출과 사용률을 비교할 수 있습니다.</span><button type="button" className="outline-button" onClick={() => navigateTo('budget')}>월 예산 설정</button></div> : <><div className="monthly-budget-metrics"><div><small>월 예산</small><strong>{currency(activeBudget)}<i>원</i></strong></div><div><small>실제 소비 지출</small><strong>{currency(monthTotals.expense)}<i>원</i></strong></div><div><small>{budgetUsage?.over ? '초과 금액' : '남은 예산'}</small><strong className={budgetUsage?.over ? 'expense-text' : ''}>{currency(budgetUsage?.over ? -budgetUsage.remaining : budgetUsage?.remaining ?? 0n)}<i>원</i></strong></div><div><small>사용률</small><strong>{activeBudget === 0 ? monthTotals.expense === 0n ? '산정 불가 (예산 0원)' : '예산 0원 · 소비 발생' : `${budgetUsage?.percent?.toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1')}%${budgetUsage?.over ? ' · 예산 초과' : ''}`}</strong></div></div><div className="monthly-budget-progress" role="progressbar" aria-label={`${monthLabel(visibleMonth)} 소비 예산 사용률`} aria-valuemin={0} aria-valuemax={activeBudget === 0 ? undefined : 100} aria-valuenow={activeBudget === 0 ? undefined : Math.min(100, budgetUsage?.percent ?? 0)} aria-valuetext={activeBudget === 0 ? (monthTotals.expense === 0n ? '예산 0원, 소비 지출 없음' : `예산 0원, ${currency(monthTotals.expense)}원 사용`) : `${budgetUsage?.percent}% 사용`}><span style={{ width: `${budgetUsage?.fillPercent ?? 0}%` }} /></div><p className="monthly-budget-footnote">소비 지출만 반영합니다. 수입과 저축 납입은 제외되며, 카테고리별 예산은 예산 화면에서 확인할 수 있습니다.</p></>}</section><section className="category-summary"><div className="category-summary-heading"><div><p className="eyebrow">SPENDING BREAKDOWN</p><h2>이번 달 항목별 소비 지출</h2></div><span>{monthExpenseCount}건 기록</span></div>{Object.keys(expenseByCategory).length ? <div className="category-list">{Object.entries(expenseByCategory).sort((a, b) => a[1] > b[1] ? -1 : a[1] < b[1] ? 1 : 0).map(([name, amount]) => <div className="category-line" key={name}><div className="category-line-label"><span>{name}</span><b>{currency(amount)}<i>원 · {monthTotals.expense > 0n ? `${Number((amount * 10000n) / monthTotals.expense) / 100}%` : '0%'}</i></b></div><div className="progress-track"><span style={{ width: `${monthTotals.expense > 0n ? Math.max(3, Number((amount * 10000n) / monthTotals.expense) / 100) : 0}%` }} /></div></div>)}</div> : <p className="category-empty">이번 달 소비 지출이 기록되면 항목별 금액과 비중을 표시합니다. 저축 계획 납입은 여기에 포함하지 않습니다.</p>}</section><MonthlySpendingTrend transactions={monthTransactions.filter((item) => item.kind === 'expense' && !isSavingTransaction(item))} month={activeMonthKey} /></>}
            {currentPage === 'budget' && <section className="budget-page-content"><section className={`budget-panel ${budgetUsage?.over ? 'is-over' : ''}`} aria-labelledby="budget-title"><div className="budget-panel-heading"><div><p className="eyebrow">MONTHLY EXPENSE BUDGET</p><h2 id="budget-title">{monthLabel(visibleMonth)} 소비 지출 예산</h2></div>{activeBudget !== null && <span className="budget-status">{budgetUsage?.over ? '예산 초과' : '예산 범위 안'}</span>}</div>{budgetError && <p className="budget-error" role="alert">예산을 불러오지 못했습니다. {budgetError}</p>}{activeBudget === null ? <p className="budget-guidance">이 달의 예산이 설정되지 않았습니다. 월 예산을 입력하고 저장하면 실제 소비 지출·남은 금액·사용률을 비교할 수 있습니다.</p> : <div className="budget-details"><div className="budget-metrics"><div><small>실제 소비 지출</small><strong>{currency(monthTotals.expense)}<i>원</i></strong></div><div><small>{budgetUsage?.over ? '초과 금액' : '남은 예산'}</small><strong className={budgetUsage?.over ? 'expense-text' : ''}>{currency(budgetUsage?.over ? -budgetUsage.remaining : budgetUsage?.remaining ?? 0n)}<i>원</i></strong></div><div><small>월 소비 예산</small><strong>{currency(activeBudget ?? 0)}<i>원</i></strong></div></div>{activeBudget !== null && <><div className="budget-progress-row"><span>사용률</span>{activeBudget === 0 ? <strong>{monthTotals.expense === 0n ? '산정 불가 (예산 0원)' : `초과 · ${currency(monthTotals.expense)}원 사용`}</strong> : <strong>{budgetUsage?.percent?.toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1')}%{budgetUsage?.over ? ' · 예산 초과' : ''}</strong>}</div><div className="budget-progress-track" role="progressbar" aria-label={`${monthLabel(visibleMonth)} 소비 예산 사용률`} aria-valuemin={0} aria-valuemax={activeBudget === 0 ? undefined : 100} aria-valuenow={activeBudget === 0 ? undefined : Math.min(100, budgetUsage?.percent ?? 0)} aria-valuetext={activeBudget === 0 ? (monthTotals.expense === 0n ? '예산 0원, 소비 지출 없음' : `예산 0원, ${currency(monthTotals.expense)}원 초과`) : `${budgetUsage?.percent}% 사용`}><span style={{ width: `${budgetUsage?.fillPercent ?? 0}%` }} /></div><p className="budget-state-text" role="status">{activeBudget === 0 ? (monthTotals.expense === 0n ? '예산은 0원이며 아직 소비 지출이 없습니다.' : `예산 0원에서 ${currency(monthTotals.expense)}원 초과했습니다.`) : budgetUsage?.over ? `예산을 ${currency(-budgetUsage.remaining)}원 초과했습니다.` : `예산보다 ${currency(budgetUsage?.remaining ?? 0n)}원 남았습니다.`}</p></>}</div>}{activeBudget !== null && monthTransactions.length === 0 && <p className="budget-guidance" role="status">아직 이 달의 거래가 없습니다. 거래를 추가하면 예산 사용 현황에 반영됩니다.</p>}<p className="budget-guidance">저축 계획 납입은 소비 지출 예산에 포함하지 않습니다. 반복 관리의 예상액도 실제 거래 생성 전까지 예산에서 제외됩니다.</p><form className="budget-form" onSubmit={persistBudget}><label htmlFor="monthly-budget-input">월 예산 <span className="sr-only">원 단위 정수</span></label><div className="budget-input-wrap"><AmountInput id="monthly-budget-input" value={budgetInput} onValueChange={setBudgetInput} placeholder="예: 500000" aria-label={`${monthLabel(visibleMonth)} 예산 입력`} /><span className="amount-currency">원</span></div><button className="primary-button" type="submit" disabled={savingBudget}>{savingBudget ? '저장 중…' : activeBudget === null ? '예산 설정' : '예산 수정'}</button>{activeBudget !== null && <button type="button" className="budget-delete" onClick={deleteBudget}>삭제</button>}</form><section className="category-budget-section" aria-labelledby="category-budget-title"><div className="category-budget-heading"><div><p className="eyebrow">CATEGORY BUDGETS</p><h3 id="category-budget-title">카테고리별 소비 예산</h3><p>선택한 달의 소비 지출을 카테고리 예산과 비교합니다.</p></div></div><div className="category-budget-overview"><span>카테고리 예산 합계 <strong>{currency(categoryBudgetSummary.budgetTotal)}원</strong></span>{categoryBudgetSummary.monthlyBudgetDifference === null ? <span>월간 총예산을 설정하면 카테고리 합계와 차이를 비교할 수 있습니다.</span> : <span>월간 총예산보다 {categoryBudgetSummary.monthlyBudgetDifference >= 0n ? '적음' : '많음'} <strong>{currency(categoryBudgetSummary.monthlyBudgetDifference >= 0n ? categoryBudgetSummary.monthlyBudgetDifference : -categoryBudgetSummary.monthlyBudgetDifference)}원</strong></span>}</div>{categoryBudgetError && <p className="budget-error" role="alert">{categoryBudgetError}</p>}{categoryExpenseMismatch && <p className="budget-error" role="status">카테고리별 소비 지출 합계와 월간 합계가 일치하지 않습니다. 거래 분류를 확인해 주세요.</p>}{categoryBudgetSummary.rows.length ? <div className="category-budget-list">{categoryBudgetSummary.rows.map((row) => <article className={`category-budget-row ${row.usage?.over ? 'is-over' : ''}`} key={row.category}><div className="category-budget-row-heading"><strong>{row.category}</strong>{row.budget === null ? <span className="category-budget-unset">예산 미설정</span> : <span className={row.usage?.over ? 'category-budget-status is-over' : 'category-budget-status'}>{row.usage?.over ? `예산 초과 ${currency(-row.usage.remaining)}원` : `예산 잔액 ${currency(row.usage?.remaining ?? 0n)}원`}</span>}</div><div className="category-budget-metrics"><span>설정 예산 <b>{row.budget === null ? '미설정' : `${currency(row.budget)}원`}</b></span><span>실제 지출 <b>{currency(row.expense)}원</b></span><span>사용률 <b>{row.budget === null ? '—' : row.budget === 0 ? (row.expense === 0n ? '산정 불가 (예산 0원)' : '예산 0원 · 초과') : `${row.usage?.percent?.toFixed(1)}%`}</b></span></div>{row.budget !== null && <div className="category-budget-progress" role="progressbar" aria-label={`${row.category} 예산 사용률`} aria-valuemin={0} aria-valuemax={row.budget === 0 ? undefined : 100} aria-valuenow={row.budget === 0 ? undefined : Math.min(100, row.usage?.percent ?? 0)} aria-valuetext={row.budget === 0 ? (row.expense === 0n ? '예산 0원, 지출 없음' : `예산 0원에서 ${currency(row.expense)}원 초과`) : `${row.usage?.percent}% 사용`}><span className={row.usage?.over ? 'is-over' : ''} style={{ width: `${row.usage?.fillPercent ?? 0}%` }} /></div>}<div className="category-budget-actions">{row.category === UNCLASSIFIED_CATEGORY ? <small>거래 카테고리가 비어 있는 소비 지출을 이 예산에서 함께 관리합니다.</small> : row.budget === null ? <small>아래에서 이 카테고리의 월 예산을 설정하세요.</small> : null}{<button type="button" className="outline-button" onClick={() => { setCategoryBudgetCategory(row.category); setCategoryBudgetInput(String(row.budget ?? '')); setEditingCategoryBudget(row.budget === null ? null : row.category); categoryBudgetInputRef.current?.focus(); }}>{row.budget === null ? '예산 설정' : '수정'}</button>}{row.budget !== null && <button type="button" className="budget-delete" onClick={() => { void removeCategoryBudget(row.category); }}>삭제</button>}</div></article>)}</div> : <p className="category-budget-empty">지출 카테고리가 없습니다. 거래 카테고리가 등록되면 여기에서 예산을 설정할 수 있습니다.</p>}<form className="category-budget-form" onSubmit={saveCategoryBudget}><label>카테고리<select value={categoryBudgetCategory} onChange={(event) => { setCategoryBudgetCategory(event.target.value); setEditingCategoryBudget(null); }}><option value="">카테고리 선택</option>{expenseCategories.filter((name) => !Object.prototype.hasOwnProperty.call(categoryBudgets, name) || name === editingCategoryBudget).map((name) => <option value={name} key={name}>{name}</option>)}</select></label><label>예산 금액<AmountInput inputRef={categoryBudgetInputRef} id="category-budget-input" value={categoryBudgetInput} onValueChange={setCategoryBudgetInput} placeholder="원 단위 금액" /></label><button type="submit" className="primary-button" disabled={savingCategoryBudget || !categoryBudgetCategory}>{savingCategoryBudget ? '저장 중…' : editingCategoryBudget ? '변경 저장' : '카테고리 예산 추가'}</button>{editingCategoryBudget && <button type="button" className="outline-button" onClick={() => { setEditingCategoryBudget(null); setCategoryBudgetCategory(''); setCategoryBudgetInput(''); }}>취소</button>}</form></section></section><p className="budget-page-note">예산은 선택한 달에 실제 저장된 소비 지출만 기준으로 계산됩니다.</p></section>}
            {currentPage === 'fixed-expenses' && <FixedExpenseManager key={session?.user.id || activeMonthKey} revision={fixedExpenseRevision} month={activeMonthKey} categories={categories} onTransactionsCreated={(created) => {
                setTransactions((current) => {
                    const merged = new Map(current.map((item) => [item.id, item]));
                    created.forEach((item) => merged.set(item.id, item));
                    return [...merged.values()];
                });
                setFixedExpenseRevision((revision) => revision + 1);
            }} />}
            {currentPage === 'transactions' && <section className="all-transactions-card" aria-labelledby="all-transactions-title">
                <div className="all-transactions-heading"><div><p className="eyebrow">TRANSACTION SEARCH</p><h2 id="all-transactions-title">전체 거래 검색</h2><p>저장된 거래를 기간·항목·구분 또는 메모로 찾아보세요.</p></div><span className="search-result-count">{transactionSearchSummary.count}건</span></div>
                <div className="filters"><label className="search-box"><span aria-hidden="true">⌕</span><input aria-label="거래 항목 및 메모 검색" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="항목, 메모, 결제 수단 검색" /></label><button type="button" className="filter-reset" onClick={resetFilters} disabled={!isFiltering}>초기화</button></div>
                <div className="filter-options"><label>시작일<input aria-label="검색 시작일" type="date" value={filterFromDate} max={filterToDate || undefined} onChange={(event) => setFilterFromDate(event.target.value)} /></label><label>종료일<input aria-label="검색 종료일" type="date" value={filterToDate} min={filterFromDate || undefined} onChange={(event) => setFilterToDate(event.target.value)} /></label><label>항목<select aria-label="항목 필터" value={filterCategory} onChange={(event) => setFilterCategory(event.target.value)}><option value="all">모든 항목</option>{categories.map((item, index) => <option key={item.kind + '-' + item.name + '-' + index} value={item.name}>{item.name}</option>)}</select></label><label>구분<select aria-label="수입·지출 필터" value={filterKind} onChange={(event) => setFilterKind(event.target.value as 'all' | Kind)}><option value="all">전체</option><option value="income">수입</option><option value="expense">지출</option></select></label></div>
                <section className="transaction-search-summary" aria-label="현재 검색 결과 합계" aria-live="polite"><div className="transaction-search-summary-heading"><strong>현재 검색 결과 기준</strong>{transactionSearchSummary.count === 0 && <span>검색 결과 없음 · 0건</span>}</div><dl className="transaction-search-summary-values"><div><dt>거래 건수</dt><dd>{transactionSearchSummary.count}건</dd></div><div className="income-summary"><dt>수입</dt><dd>+{currency(transactionSearchSummary.income)}원</dd></div><div className="expense-summary"><dt>소비 지출</dt><dd>−{currency(transactionSearchSummary.expense)}원</dd></div><div className="saving-summary"><dt>저축·이체</dt><dd>−{currency(transactionSearchSummary.saving)}원</dd></div><div className="balance-summary"><dt>차액 <small>(수입 − 소비 지출 − 저축)</small></dt><dd>{transactionSearchSummary.balance < 0n ? '−' : transactionSearchSummary.balance > 0n ? '+' : ''}{currency(transactionSearchSummary.balance < 0n ? -transactionSearchSummary.balance : transactionSearchSummary.balance)}원</dd></div></dl></section>
                <div className="all-transactions-list" aria-live="polite">{filteredTransactions.length ? filteredTransactions.map((item) => <article className="transaction-row" key={item.id}><span className={'transaction-icon ' + item.kind} aria-hidden="true">{item.kind === 'income' ? '↗' : '↘'}</span><time className="transaction-date" dateTime={item.date}>{item.date}</time><div className="transaction-info"><div><strong>{item.category}</strong><span className={'kind-label ' + (item.kind === 'income' ? 'income-text' : 'expense-text')}>{item.kind === 'income' ? '수입' : '지출'}</span></div><p>{item.payment_method}{item.memo ? ' · ' + item.memo : ''}</p></div><strong className={'transaction-amount ' + (item.kind === 'income' ? 'income-text' : 'expense-text')}>{item.kind === 'income' ? '+' : '−'}{currency(Number(item.amount))}<i>원</i></strong></article>) : <div className="empty-state search-empty"><span className="empty-symbol" aria-hidden="true">✳</span><p>검색 조건에 맞는 거래가 없습니다.</p><small>기간, 항목, 구분 또는 검색어를 조정하거나 초기화해 보세요.</small></div>}</div>
            </section>}
            <footer className="footer"><span>가계부</span><span>{isDemo ? '이 브라우저에 저장됩니다.' : '개인 계정으로 동기화 중'}</span></footer></div>

        <nav className="bottom-nav" aria-label="주요 메뉴">{pageDefinitions.map((page) => <a key={page.id} href={pagePath(page.id)} className={currentPage === page.id ? 'active' : ''} aria-current={currentPage === page.id ? 'page' : undefined} onClick={(event) => { event.preventDefault(); navigateTo(page.id); }}>{page.id === 'calendar' ? <span aria-hidden="true">{page.icon}</span> : <span className="nav-icon" aria-hidden="true" dangerouslySetInnerHTML={{ __html: page.icon }} />}<small>{page.label}</small></a>)}</nav>
        {settingsOpen && <div className={`modal-backdrop settings-backdrop ${closingModal ? 'is-closing' : ''}`} onMouseDown={(event) => { if (event.target === event.currentTarget) closeModal(() => setSettingsOpen(false)); }}><section ref={settingsDialogRef} className="dialog settings-dialog" role="dialog" aria-modal="true" aria-labelledby="settings-dialog-title" aria-describedby="settings-dialog-description"><div className="dialog-heading"><div><p className="eyebrow">PREFERENCES</p><h2 id="settings-dialog-title">설정</h2></div><button ref={settingsCloseRef} className="close-button" type="button" aria-label="설정 닫기" onClick={() => closeModal(() => setSettingsOpen(false))}>×</button></div><div className="settings-section"><h3>글자 크기</h3><p id="settings-dialog-description">화면 전체에 적용됩니다. 현재 단계와 미리보기를 확인해 조절하세요.</p><div className="font-controls" role="group" aria-label="화면 글자 크기 조절"><button type="button" aria-label="글자 크기 한 단계 작게" aria-describedby="font-size-boundary" disabled={fontAdjust === 0} onClick={() => setFontAdjust((size) => Math.max(0, size - 1))}>가− <span>작게</span></button><output aria-live="polite" aria-atomic="true">{fontAdjust === 0 ? '작게 · 최소' : fontAdjust === 1 ? '기본' : fontAdjust === 2 ? '크게' : '가장 크게 · 최대'}</output><button type="button" aria-label="글자 크기 한 단계 크게" aria-describedby="font-size-boundary" disabled={fontAdjust === 3} onClick={() => setFontAdjust((size) => Math.min(3, size + 1))}>가＋ <span>크게</span></button><button className="font-reset" type="button" aria-label="기본 글자 크기로 초기화" onClick={() => setFontAdjust(1)}>기본 크기로 초기화</button></div><p id="font-size-boundary" className="font-size-boundary" role="status">{fontAdjust === 0 ? '최소 크기입니다. 더 작게 조절할 수 없습니다.' : fontAdjust === 3 ? '최대 크기입니다. 더 크게 조절할 수 없습니다.' : '글자 크기는 최소부터 최대까지 4단계로 조절할 수 있습니다.'}</p><div className="font-preview" aria-label="글자 크기 미리보기"><span>미리보기</span><h4>화면 제목 예시</h4><p>이 문장은 선택한 글자 크기로 표시됩니다.</p><small>보조 설명은 본문보다 작게 보입니다.</small></div>{isDemo ? <LocalDataBackupControls /> : <><p className="settings-sync-note">글자 크기는 기기별 설정이며 서버 동기화되지 않습니다.</p><section className="local-backup-section" aria-labelledby="account-backup-title"><div><h3 id="account-backup-title">서버 백업 및 로컬 자료 이전</h3><p>계정 서버 데이터와 브라우저 로컬 데이터는 서로 다른 JSON입니다. 기존 로컬 자료는 자동 업로드하거나 삭제하지 않습니다.</p></div><button type="button" className="outline-button" onClick={() => void exportServerBackup()}>로그인 계정 서버 백업</button><button type="button" className="outline-button" onClick={exportLocalBackup}>현재 기기 로컬 JSON 백업</button><p>계정 export는 서버 거래·카테고리·예산·정기 항목을 포함합니다. 서버 복원은 현재 제공하지 않습니다.</p><label>이전할 로컬 JSON 파일 선택<input type="file" accept="application/json,.json" multiple onChange={(event) => void readMigrationFiles(event)} /></label><button type="button" className="outline-button" onClick={() => void showLocalMigrationPreview()}>현재 기기 및 선택 파일 미리보기</button>{migrationSources.length > 0 && <ul>{migrationSources.map((source) => <li key={source.name}>{source.name} <button type="button" onClick={() => removeMigrationSource(source.name)}>제외</button></li>)}</ul>}{migrationReview && <><p>출처 {migrationReview.sources.length}개 · 예산 {migrationReview.counts.monthlyBudgets} · 카테고리 예산 {migrationReview.counts.categoryBudgets} · 정기 항목 {migrationReview.counts.fixedExpenses} · 생성 상태 {migrationReview.counts.generations}</p><p>동일 중복 {migrationReview.exactDuplicates + migrationReview.exactServerDuplicates} · 로컬 충돌 {migrationReview.conflicts.length} · 서버 충돌 {migrationReview.serverConflicts.length}</p><p>기존 서버 snapshot 건수: 예산 {migrationReview.server.monthlyBudgets.length}, 카테고리 예산 {migrationReview.server.categoryBudgets.length}, 정기 항목 {migrationReview.server.fixedExpenses.length}, 생성 상태 {migrationReview.server.generations.length}</p>{[...migrationReview.serverConflicts.map((conflict) => ({ ...conflict, scope: '서버' })), ...migrationReview.conflicts.map((conflict) => ({ ...conflict, scope: '로컬 출처' }))].map((conflict, index) => <p key={index}>{conflict.scope} 충돌 · {conflict.domain}/{conflict.key}: 기존값과 가져올 값 비교</p>)}<fieldset><legend>충돌 처리 (반드시 선택)</legend><label><input type="radio" name="migration-policy" checked={migrationPolicy === 'keep-server'} onChange={() => setMigrationPolicy('keep-server')} />기존 서버 값 유지</label><label><input type="radio" name="migration-policy" checked={migrationPolicy === 'use-import'} onChange={() => setMigrationPolicy('use-import')} />선택한 로컬 값 적용</label></fieldset><button type="button" className="primary-button" disabled={migrationBusy || !migrationPolicy} onClick={() => void confirmLocalMigration()}>{migrationBusy ? '이전 중…' : '확인 후 예산·정기 데이터 이전'}</button></>}{serverBackupMessage && <p role="status">{serverBackupMessage}</p>}{migrationMessage && <p role="status">{migrationMessage}</p>}</section></>}</div></section></div>}
        {error && <div className="toast error-toast" role="alert"><span>!</span>{error}<button aria-label="오류 메시지 닫기" onClick={() => setError('')}>×</button></div>} {notice && <div className="toast notice-toast" role="status">✓ {notice}<button aria-label="안내 메시지 닫기" onClick={() => setNotice('')}>×</button></div>}
        {editor && <div className={'modal-backdrop' + (closingModal ? ' is-closing' : '')} onMouseDown={(event) => { if (event.target === event.currentTarget) closeModal(() => setEditor(null)); }}><section className="dialog transaction-dialog" role="dialog" aria-modal="true" aria-labelledby="transaction-dialog-title"><div className="dialog-heading"><div><p className="eyebrow">{editor.id ? 'EDIT RECORD' : 'NEW RECORD'}</p><h2 id="transaction-dialog-title">{editor.id ? '거래 수정' : '거래 기록하기'}</h2></div><button className="close-button" aria-label="닫기" onClick={() => closeModal(() => setEditor(null))}>×</button></div><form onSubmit={persistTransaction}><label>날짜 <span className="required">*</span><input type="date" required value={editor.date} onChange={(event) => setEditor({ ...editor, date: event.target.value })} /></label><fieldset className="kind-toggle"><legend>구분 <span className="required">*</span></legend><label className={editor.kind === 'expense' ? 'active expense-active' : ''}><input type="radio" name="kind" value="expense" checked={editor.kind === 'expense'} onChange={() => setEditor({ ...editor, kind: 'expense', category: categories.find((item) => item.kind === 'expense')?.name || '식비' })} />지출</label><label className={editor.kind === 'income' ? 'active income-active' : ''}><input type="radio" name="kind" value="income" checked={editor.kind === 'income'} onChange={() => setEditor({ ...editor, kind: 'income', category: categories.find((item) => item.kind === 'income')?.name || '급여' })} />수입</label></fieldset><label>금액 <span className="required">*</span><div className="amount-field"><AmountInput required aria-label="거래 금액" value={transactionAmountDraft} onValueChange={setTransactionAmountDraft} placeholder="0" /><span className="amount-currency">원</span></div><small>0보다 큰 원 단위 금액을 입력해 주세요.</small></label><div className="form-two"><label>항목 <span className="required">*</span><select required value={editor.category} onChange={(event) => setEditor({ ...editor, category: event.target.value })}>{categories.filter((item) => item.kind === editor.kind).map((item, index) => <option key={item.kind + '-' + item.name + '-' + index} value={item.name}>{item.name}</option>)}</select><small>최대 24자</small></label><button className="add-category-inline" type="button" onClick={() => setShowCategories(true)}>＋ 항목 추가</button></div><label>결제 수단 <span className="required">*</span><select required value={editor.payment_method} onChange={(event) => setEditor({ ...editor, payment_method: event.target.value })}><option>카드</option><option>현금</option><option>계좌이체</option><option>교통카드</option><option>간편결제</option><option>기타</option></select><small>최대 32자</small></label><label>메모 <span className="optional">선택</span><textarea maxLength={200} rows={3} value={editor.memo} onChange={(event) => setEditor({ ...editor, memo: event.target.value })} placeholder="어떤 거래였는지 간단히 적어 보세요." /><small>최대 200자</small></label><div className="dialog-actions"><button className="outline-button" type="button" onClick={() => closeModal(() => setEditor(null))}>취소</button><button className="primary-button" type="submit" disabled={savingTransaction}>{savingTransaction ? '저장 중…' : editor.id ? '수정 내용 저장' : '기록 저장'}</button></div></form></section></div>}
        {showCategories && <div className={'modal-backdrop' + (closingModal ? ' is-closing' : '')} onMouseDown={(event) => { if (event.target === event.currentTarget) closeModal(() => setShowCategories(false)); }}><section className="dialog category-dialog" role="dialog" aria-modal="true" aria-labelledby="category-dialog-title"><div className="dialog-heading"><div><p className="eyebrow">PERSONAL CATEGORIES</p><h2 id="category-dialog-title">항목 관리</h2></div><button className="close-button" aria-label="닫기" onClick={() => closeModal(() => setShowCategories(false))}>×</button></div><p className="category-dialog-copy">내 소비 습관에 맞는 항목을 추가해 보세요. 추가한 항목은 다음 접속에도 사용할 수 있어요.</p><form className="new-category-form" onSubmit={addCategory}><label className="sr-only" htmlFor="category-kind">항목 구분</label><select id="category-kind" value={editor?.kind || 'expense'} onChange={(event) => { if (editor) setEditor({ ...editor, kind: event.target.value as Kind }); }}><option value="expense">지출</option><option value="income">수입</option></select><label className="sr-only" htmlFor="new-category-name">새 항목 이름</label><input id="new-category-name" required maxLength={24} value={newCategory} onChange={(event) => setNewCategory(event.target.value)} placeholder="새 항목 이름" /><button className="primary-button" type="submit">추가</button></form><small>항목 이름은 최대 24자입니다.</small><div className="category-manage-list">{(['expense', 'income'] as Kind[]).map((kind) => <div key={kind}><h3>{kind === 'expense' ? '지출 항목' : '수입 항목'}</h3><div className="category-chips">{categories.filter((item) => item.kind === kind).map((item, index) => <span key={`${item.name}-${index}`}>{item.name}</span>)}</div></div>)}</div><div className="dialog-actions"><button className="primary-button" onClick={() => closeModal(() => setShowCategories(false))}>완료</button></div></section></div>}
    </main >;
}
