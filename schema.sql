-- Run once in the Supabase dashboard: SQL Editor > New query > Run
create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  website text not null default '',
  description text not null default '',
  category text not null default '',
  price numeric(10,2) not null check (price >= 0),
  currency text not null default 'EUR' check (currency ~ '^[A-Z]{3}$'),
  cycle text not null default 'monthly' check (cycle in ('weekly','monthly','yearly')),
  next_payment_date date not null,
  remind_days integer not null default 3 check (remind_days >= 0),
  created_at timestamptz not null default clock_timestamp()
);
create index on public.subscriptions (user_id);

-- Each signed-in user can only see and change their own rows
alter table public.subscriptions enable row level security;
revoke all on public.subscriptions from anon, authenticated;
grant select, insert, update, delete on public.subscriptions to authenticated;
create policy "own rows" on public.subscriptions for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Used by Import: replaces your list in one step, so a failed import changes nothing
create function public.replace_subscriptions(items jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.subscriptions where user_id = auth.uid();
  insert into public.subscriptions
    (name, website, description, category, price, currency, cycle, next_payment_date, remind_days)
  select name, website, description, category, price, currency, cycle, next_payment_date, remind_days
  from jsonb_to_recordset(items) as x(name text, website text, description text, category text,
    price numeric, currency text, cycle text, next_payment_date date, remind_days integer);
end $$;
revoke execute on function public.replace_subscriptions(jsonb) from public, anon;
grant execute on function public.replace_subscriptions(jsonb) to authenticated;
