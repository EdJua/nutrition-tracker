-- 006: «Итоги недели» — разборы питания за прошлую неделю, у каждого свои. Без удалений, повторный запуск безопасен.
create table if not exists weekly_reviews (
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  week_start date not null,           -- понедельник разобранной недели
  review jsonb not null,              -- {title, wins[], gaps[], focus}
  seen boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (user_id, week_start)
);
alter table weekly_reviews enable row level security;
drop policy if exists "own weekly reviews" on weekly_reviews;
create policy "own weekly reviews" on weekly_reviews for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Без этого RLS-политика не помогает: роли authenticated нужны права на саму таблицу.
grant select, insert, update on public.weekly_reviews to authenticated;
