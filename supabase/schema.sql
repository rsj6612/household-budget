-- Supabase SQL Editor에서 전체 실행하세요.
-- 모든 행의 소유자 확인은 RLS로 강제합니다. service_role 키를 브라우저에 넣지 마세요.

create extension if not exists pgcrypto;

create table if not exists public.categories (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    name text not null check (char_length(trim(name)) between 1 and 24),
    kind text not null check (kind in ('income', 'expense')),
    created_at timestamptz not null default now(),
    unique (user_id, name, kind)
);

create table if not exists public.transactions (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    date date not null,
    kind text not null check (kind in ('income', 'expense')),
    amount bigint not null check (amount > 0),
    category text not null check (char_length(trim(category)) between 1 and 24),
    payment_method text not null check (char_length(trim(payment_method)) between 1 and 32),
    memo text not null default '' check (char_length(memo) <= 200),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists transactions_user_date_idx on public.transactions (user_id, date desc);
create index if not exists transactions_user_category_idx on public.transactions (user_id, category);

alter table public.categories enable row level security;
alter table public.transactions enable row level security;

-- 소유자의 행만 조회, 추가, 변경, 삭제할 수 있습니다.
drop policy if exists "categories_select_own" on public.categories;
create policy "categories_select_own" on public.categories for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "categories_insert_own" on public.categories;
create policy "categories_insert_own" on public.categories for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "categories_update_own" on public.categories;
create policy "categories_update_own" on public.categories for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "categories_delete_own" on public.categories;
create policy "categories_delete_own" on public.categories for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "transactions_select_own" on public.transactions;
create policy "transactions_select_own" on public.transactions for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "transactions_insert_own" on public.transactions;
create policy "transactions_insert_own" on public.transactions for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "transactions_update_own" on public.transactions;
create policy "transactions_update_own" on public.transactions for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "transactions_delete_own" on public.transactions;
create policy "transactions_delete_own" on public.transactions for delete to authenticated using ((select auth.uid()) = user_id);

-- API 역할에 필요한 최소 테이블 권한을 부여합니다. RLS가 모든 행 접근을 제한합니다.
grant select, insert, update, delete on public.categories to authenticated;
grant select, insert, update, delete on public.transactions to authenticated;
revoke all on public.categories from anon;
revoke all on public.transactions from anon;
