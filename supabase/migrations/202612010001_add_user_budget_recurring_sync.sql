-- Additive migration: leaves existing transactions, categories, and all local browser data untouched.
begin;
-- Apply manually only after reviewing the target project's current schema and obtaining a backup.

create table if not exists public.monthly_budgets (
    user_id uuid not null references auth.users(id) on delete cascade,
    month text not null check (month ~ '^([0-9]{4})-(0[1-9]|1[0-2])$' and substring(month, 1, 4)::integer > 0),
    amount bigint not null check (amount >= 0),
    revision bigint not null default 1 check (revision > 0),
    updated_at timestamptz not null default now(),
    primary key (user_id, month)
);

create table if not exists public.category_budgets (
    user_id uuid not null references auth.users(id) on delete cascade,
    month text not null check (month ~ '^([0-9]{4})-(0[1-9]|1[0-2])$' and substring(month, 1, 4)::integer > 0),
    category text not null check (char_length(trim(category)) between 1 and 24),
    amount bigint not null check (amount >= 0),
    revision bigint not null default 1 check (revision > 0),
    updated_at timestamptz not null default now(),
    primary key (user_id, month, category)
);

create table if not exists public.fixed_expenses (
    id uuid not null default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    name text not null check (char_length(trim(name)) between 1 and 60),
    amount bigint not null check (amount > 0),
    category text not null check (char_length(trim(category)) between 1 and 24),
    payment_method text not null check (char_length(trim(payment_method)) between 1 and 32),
    due_day integer not null check (due_day between 1 and 31),
    memo text not null default '' check (char_length(memo) <= 200),
    active boolean not null default true,
    type text not null default 'expense' check (type in ('expense', 'income', 'saving')),
    recurrence text not null default 'monthly' check (recurrence in ('weekly', 'monthly', 'yearly')),
    start_date date not null,
    due_month integer not null check (due_month between 1 and 12),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    revision bigint not null default 1 check (revision > 0),
    primary key (id),
    unique (user_id, id)
);

create index if not exists fixed_expenses_user_active_idx on public.fixed_expenses (user_id, active);

create table if not exists public.fixed_expense_generations (
    user_id uuid not null references auth.users(id) on delete cascade,
    fixed_expense_id uuid not null,
    month text not null check (month ~ '^([0-9]{4})-(0[1-9]|1[0-2])$' and substring(month, 1, 4)::integer > 0),
    occurrence_date date not null,
    transaction_id uuid not null,
    status text not null check (status in ('pending', 'completed')),
    snapshot jsonb not null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    primary key (user_id, fixed_expense_id, occurrence_date),
    unique (user_id, transaction_id),
    -- 정기 항목 삭제 후에도 생성 이력을 보존하기 위해 참조 FK는 두지 않습니다.
    check (jsonb_typeof(snapshot) = 'object')
);

create index if not exists fixed_expense_generations_user_month_idx on public.fixed_expense_generations (user_id, month);

alter table public.monthly_budgets enable row level security;
alter table public.category_budgets enable row level security;
alter table public.fixed_expenses enable row level security;
alter table public.fixed_expense_generations enable row level security;

-- Do not replace existing policies. Abort before mutation if any policy already exists on the new table names.
do $$
declare
    target_table text;
begin
    foreach target_table in array array['monthly_budgets','category_budgets','fixed_expenses','fixed_expense_generations'] loop
        if exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = target_table) then
            raise exception 'policies already exist on public.%: review manually before applying this migration', target_table;
        end if;
    end loop;
end;
$$;

create policy monthly_budgets_select_own on public.monthly_budgets for select to authenticated using ((select auth.uid()) = user_id);
create policy monthly_budgets_insert_own on public.monthly_budgets for insert to authenticated with check ((select auth.uid()) = user_id);
create policy monthly_budgets_update_own on public.monthly_budgets for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy monthly_budgets_delete_own on public.monthly_budgets for delete to authenticated using ((select auth.uid()) = user_id);

create policy category_budgets_select_own on public.category_budgets for select to authenticated using ((select auth.uid()) = user_id);
create policy category_budgets_insert_own on public.category_budgets for insert to authenticated with check ((select auth.uid()) = user_id);
create policy category_budgets_update_own on public.category_budgets for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy category_budgets_delete_own on public.category_budgets for delete to authenticated using ((select auth.uid()) = user_id);

create policy fixed_expenses_select_own on public.fixed_expenses for select to authenticated using ((select auth.uid()) = user_id);
create policy fixed_expenses_insert_own on public.fixed_expenses for insert to authenticated with check ((select auth.uid()) = user_id);
create policy fixed_expenses_update_own on public.fixed_expenses for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy fixed_expenses_delete_own on public.fixed_expenses for delete to authenticated using ((select auth.uid()) = user_id);

create policy fixed_expense_generations_select_own on public.fixed_expense_generations for select to authenticated using ((select auth.uid()) = user_id);
create policy fixed_expense_generations_insert_own on public.fixed_expense_generations for insert to authenticated with check ((select auth.uid()) = user_id);
create policy fixed_expense_generations_update_own on public.fixed_expense_generations for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy fixed_expense_generations_delete_own on public.fixed_expense_generations for delete to authenticated using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.monthly_budgets to authenticated;
grant select, insert, update, delete on public.category_budgets to authenticated;
grant select, insert, update, delete on public.fixed_expenses to authenticated;
grant select, insert, update, delete on public.fixed_expense_generations to authenticated;
revoke all on public.monthly_budgets from anon;
revoke all on public.category_budgets from anon;
revoke all on public.fixed_expenses from anon;
revoke all on public.fixed_expense_generations from anon;

-- Consistent account export; function runs as caller and the explicit auth.uid filter remains in place.
create or replace function public.export_dalgeul_account_data()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
    owner_id uuid := (select auth.uid());
begin
    if owner_id is null then raise exception 'authentication required'; end if;
    return jsonb_build_object(
        'format', 'dalgeul-account-data-backup',
        'version', 1,
        'createdAt', now(),
        'userId', owner_id,
        'data', jsonb_build_object(
            'transactions', coalesce((select jsonb_agg(to_jsonb(t) order by t.date, t.created_at, t.id) from public.transactions t where t.user_id = owner_id), '[]'::jsonb),
            'categories', coalesce((select jsonb_agg(to_jsonb(c) order by c.kind, c.name) from public.categories c where c.user_id = owner_id), '[]'::jsonb),
            'monthlyBudgets', coalesce((select jsonb_agg(to_jsonb(b) order by b.month) from public.monthly_budgets b where b.user_id = owner_id), '[]'::jsonb),
            'categoryBudgets', coalesce((select jsonb_agg(to_jsonb(b) order by b.month, b.category) from public.category_budgets b where b.user_id = owner_id), '[]'::jsonb),
            'fixedExpenses', coalesce((select jsonb_agg(to_jsonb(f) order by f.created_at, f.id) from public.fixed_expenses f where f.user_id = owner_id), '[]'::jsonb),
            'generations', coalesce((select jsonb_agg(to_jsonb(g) order by g.occurrence_date, g.fixed_expense_id) from public.fixed_expense_generations g where g.user_id = owner_id), '[]'::jsonb)
        )
    );
end;
$$;

-- Atomic import of budgets and recurring plans only. Transactions/categories are intentionally out of scope.
create or replace function public.import_dalgeul_local_data(p_data jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
    owner_id uuid := (select auth.uid());
    inserted_monthly integer := 0;
    inserted_category_budgets integer := 0;
    inserted_fixed integer := 0;
    inserted_generations integer := 0;
    expected_monthly integer;
    expected_category_budgets integer;
    expected_fixed integer;
    expected_generations integer;
begin
    if owner_id is null then raise exception 'authentication required'; end if;
    if jsonb_typeof(p_data) <> 'object'
       or jsonb_typeof(coalesce(p_data->'monthlyBudgets','[]'::jsonb)) <> 'array'
       or jsonb_typeof(coalesce(p_data->'categoryBudgets','[]'::jsonb)) <> 'array'
       or jsonb_typeof(coalesce(p_data->'fixedExpenses','[]'::jsonb)) <> 'array'
       or jsonb_typeof(coalesce(p_data->'generations','[]'::jsonb)) <> 'array' then raise exception 'invalid import payload'; end if;
    if p_data ? 'transactions' or p_data ? 'categories' then raise exception 'transactions and categories are not importable by this RPC'; end if;

    select count(*) into expected_monthly from jsonb_array_elements(coalesce(p_data->'monthlyBudgets','[]'::jsonb));
    select count(*) into expected_category_budgets from jsonb_array_elements(coalesce(p_data->'categoryBudgets','[]'::jsonb));
    select count(*) into expected_fixed from jsonb_array_elements(coalesce(p_data->'fixedExpenses','[]'::jsonb));
    select count(*) into expected_generations from jsonb_array_elements(coalesce(p_data->'generations','[]'::jsonb));
    perform pg_advisory_xact_lock(hashtext(owner_id::text)::bigint);

    if coalesce(p_data->>'conflictPolicy','') not in ('keep-server','use-import') then raise exception 'explicit conflict policy required'; end if;
    if exists (select 1 from public.fixed_expenses f join jsonb_array_elements(coalesce(p_data->'fixedExpenses','[]'::jsonb)) j on f.id = (j->>'id')::uuid where f.user_id <> owner_id) then
        raise exception 'fixed expense ID belongs to another account';
    end if;
    if exists (
        select 1 from jsonb_array_elements(coalesce(p_data->'generations','[]'::jsonb)) g
        join public.fixed_expenses f on f.id = (g->>'fixed_expense_id')::uuid
        where f.user_id <> owner_id
    ) then raise exception 'generation fixed expense ID belongs to another account'; end if;

    -- Known conflicts follow explicit user choice. Any row-count mismatch raises and rolls back the full function transaction.
    with rows as (select value as row from jsonb_array_elements(coalesce(p_data->'monthlyBudgets','[]'::jsonb))), ins as (
        insert into public.monthly_budgets (user_id,month,amount) select owner_id,row->>'month',(row->>'amount')::bigint from rows
        on conflict (user_id,month) do update set amount=excluded.amount, revision=monthly_budgets.revision+1, updated_at=now()
            where p_data->>'conflictPolicy'='use-import' and monthly_budgets.amount is distinct from excluded.amount
        returning 1
    ) select count(*) into inserted_monthly from ins;
    with rows as (select value as row from jsonb_array_elements(coalesce(p_data->'categoryBudgets','[]'::jsonb))), ins as (
        insert into public.category_budgets (user_id,month,category,amount) select owner_id,row->>'month',row->>'category',(row->>'amount')::bigint from rows
        on conflict (user_id,month,category) do update set amount=excluded.amount, revision=category_budgets.revision+1, updated_at=now()
            where p_data->>'conflictPolicy'='use-import' and category_budgets.amount is distinct from excluded.amount
        returning 1
    ) select count(*) into inserted_category_budgets from ins;
    with rows as (select value as row from jsonb_array_elements(coalesce(p_data->'fixedExpenses','[]'::jsonb))), ins as (
        insert into public.fixed_expenses (id,user_id,name,amount,category,payment_method,due_day,memo,active,type,recurrence,start_date,due_month,created_at,updated_at)
        select (row->>'id')::uuid,owner_id,row->>'name',(row->>'amount')::bigint,row->>'category',row->>'payment_method',
               (row->>'due_day')::integer,coalesce(row->>'memo',''),coalesce((row->>'active')::boolean,true),coalesce(row->>'type','expense'),
               coalesce(row->>'recurrence','monthly'),(row->>'start_date')::date,coalesce((row->>'due_month')::integer,1),
               coalesce((row->>'created_at')::timestamptz,now()),coalesce((row->>'updated_at')::timestamptz,now()) from rows
        on conflict (user_id,id) do update set name=excluded.name,amount=excluded.amount,category=excluded.category,payment_method=excluded.payment_method,
            due_day=excluded.due_day,memo=excluded.memo,active=excluded.active,type=excluded.type,recurrence=excluded.recurrence,
            start_date=excluded.start_date,due_month=excluded.due_month,revision=fixed_expenses.revision+1,updated_at=now()
            where fixed_expenses.user_id=owner_id and p_data->>'conflictPolicy'='use-import'
              and (fixed_expenses.name,fixed_expenses.amount,fixed_expenses.category,fixed_expenses.payment_method,fixed_expenses.due_day,fixed_expenses.memo,fixed_expenses.active,fixed_expenses.type,fixed_expenses.recurrence,fixed_expenses.start_date,fixed_expenses.due_month)
                  is distinct from (excluded.name,excluded.amount,excluded.category,excluded.payment_method,excluded.due_day,excluded.memo,excluded.active,excluded.type,excluded.recurrence,excluded.start_date,excluded.due_month)
        returning 1
    ) select count(*) into inserted_fixed from ins;
    with rows as (select value as row from jsonb_array_elements(coalesce(p_data->'generations','[]'::jsonb))), ins as (
        insert into public.fixed_expense_generations (user_id,fixed_expense_id,month,occurrence_date,transaction_id,status,snapshot)
        select owner_id,(row->>'fixed_expense_id')::uuid,row->>'month',(row->>'occurrence_date')::date,
               (row->>'transaction_id')::uuid,row->>'status',row->'snapshot' from rows
        on conflict (user_id,fixed_expense_id,occurrence_date) do update set transaction_id=excluded.transaction_id,status=excluded.status,snapshot=excluded.snapshot,updated_at=now()
            where p_data->>'conflictPolicy'='use-import'
              and (fixed_expense_generations.transaction_id,fixed_expense_generations.status,fixed_expense_generations.snapshot)
                  is distinct from (excluded.transaction_id,excluded.status,excluded.snapshot)
        returning 1
    ) select count(*) into inserted_generations from ins;
    if inserted_monthly > expected_monthly or inserted_category_budgets > expected_category_budgets or inserted_fixed > expected_fixed or inserted_generations > expected_generations then
        raise exception 'import row count mismatch; transaction rolled back';
    end if;
    return jsonb_build_object('monthlyBudgets',inserted_monthly,'categoryBudgets',inserted_category_budgets,'fixedExpenses',inserted_fixed,'generations',inserted_generations);
end;
$$;

revoke all on function public.export_dalgeul_account_data() from public, anon;
revoke all on function public.import_dalgeul_local_data(jsonb) from public, anon;
grant execute on function public.export_dalgeul_account_data() to authenticated;
grant execute on function public.import_dalgeul_local_data(jsonb) to authenticated;

commit;
