import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = process.cwd();
const migrationPath = join(root, 'supabase/migrations/202612010001_add_user_budget_recurring_sync.sql');
const migrationSql = await readFile(migrationPath, 'utf8');
for (const table of ['monthly_budgets', 'category_budgets', 'fixed_expenses', 'fixed_expense_generations']) {
    if (!new RegExp(`alter table public\\.${table} enable row level security`, 'i').test(migrationSql)) throw new Error(`${table} migration must enable RLS`);
    for (const action of ['select', 'insert', 'update', 'delete']) {
        const policy = migrationSql.match(new RegExp(`create policy ${table}_${action}_own on public\\.${table} for ${action} to authenticated ([^;]+);`, 'i'))?.[1] || '';
        if (!policy) throw new Error(`${table} migration must define authenticated ${action} policy`);
        if ((action === 'select' || action === 'update' || action === 'delete') && !/using \(\(select auth\.uid\(\)\) = user_id\)/i.test(policy)) throw new Error(`${table} ${action} policy must limit existing rows to auth.uid()`);
        if ((action === 'insert' || action === 'update') && !/with check \(\(select auth\.uid\(\)\) = user_id\)/i.test(policy)) throw new Error(`${table} ${action} policy must check user_id against auth.uid()`);
    }
    if (!new RegExp(`revoke all on public\\.${table} from anon`, 'i').test(migrationSql)) throw new Error(`${table} migration must revoke anon table access`);
}
for (const [table, alias] of [['transactions', 't'], ['categories', 'c'], ['monthly_budgets', 'b'], ['category_budgets', 'b'], ['fixed_expenses', 'f'], ['fixed_expense_generations', 'g']]) {
    const exportQuery = new RegExp(`from public\\.${table} ${alias} where ${alias}\\.user_id = owner_id`, 'i');
    if (!exportQuery.test(migrationSql)) throw new Error(`account export must explicitly scope ${table} rows to the authenticated user`);
}
if (!/owner_id is null then raise exception 'authentication required'/i.test(migrationSql)) throw new Error('migration RPCs must reject unauthenticated callers');
if (!/pg_advisory_xact_lock/i.test(migrationSql)) throw new Error('import must serialize concurrent account attempts');
const importSql = migrationSql.slice(migrationSql.indexOf('create or replace function public.import_dalgeul_local_data'));
if (/insert into public\.(transactions|categories)/i.test(importSql)) throw new Error('local import RPC must never write transactions/categories');
if (!/p_data \? 'transactions' or p_data \? 'categories'/i.test(importSql)) throw new Error('import must reject transaction/category payloads');
if (/drop policy/i.test(migrationSql)) throw new Error('migration must not replace existing policies');
if (!/policies already exist on public\.%: review manually before applying/i.test(migrationSql)) throw new Error('migration must stop when new-table policies already exist');
if (!/raise exception 'import row count mismatch; transaction rolled back'/i.test(migrationSql)) throw new Error('import must rollback on row-count mismatch');
if (!/begin;[\s\S]*commit;/i.test(migrationSql)) throw new Error('migration must be explicitly transactional');
const temporaryDirectory = await mkdtemp(join(tmpdir(), 'dalgeul-ledger-tests-'));
const testFiles = [
    'src/fixedExpenseUtils.test-runner.ts',
    'src/categoryBudgetSummary.test.ts',
    'src/monthlyBudgetOverview.test.ts',
    'src/monthlySpendingTrendData.test.ts',
    'src/transactionSearchSummary.test.ts',
    'src/fontSizeSettings.test.ts',
    'src/amountFormatting.test.ts',
    'src/transactionRepositoryValidation.test.ts',
    'src/localDataBackup.test.ts',
    'src/syncRepositories.test.ts',
];

try {
    console.log('Actual migration SQL RLS and atomic-import assertions: ok');
    for (const [index, entryPoint] of testFiles.entries()) {
        const outputFile = join(temporaryDirectory, `test-${index}.mjs`);
        await build({
            absWorkingDir: root,
            entryPoints: [entryPoint],
            outfile: outputFile,
            bundle: true,
            platform: 'node',
            format: 'esm',
            target: 'node18',
            define: { 'import.meta.env': JSON.stringify({ VITE_SUPABASE_URL: '', VITE_SUPABASE_PUBLISHABLE_KEY: '', VITE_SUPABASE_ANON_KEY: '' }) },
            logLevel: 'silent',
        });
        await import(`${pathToFileURL(outputFile).href}?run=${Date.now()}-${index}`);
    }
    console.log(`All ${testFiles.length} test suites passed.`);
} catch (error) {
    console.error(error);
    process.exitCode = 1;
} finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
}
