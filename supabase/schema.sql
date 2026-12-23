-- Трекер питания на двоих. Выполнить один раз в Supabase: SQL Editor → New query → вставить → Run.
-- Потом так же выполнить seed.sql (стартовая база продуктов).

-- Общая база продуктов и домашних рецептов (значения на 100 г)
create table if not exists foods (
  id bigint generated always as identity primary key,
  name text not null unique,
  aliases text[] not null default '{}',
  kind text not null default 'food' check (kind in ('food', 'recipe')),
  kcal numeric not null,
  protein numeric not null,
  fat numeric not null,
  carbs numeric not null,
  fiber numeric not null default 0,
  chol numeric not null default 0,
  satfat numeric not null default 0,
  piece_g numeric,
  portion_g numeric,
  ingredients jsonb,   -- для рецептов: [{"food_id":1,"name":"...","grams":200}]
  cooked_g numeric,    -- вес готового блюда целиком
  category text,       -- группа: veg, fruit, grain, meat, fish, egg, dairy, fat, nuts, legume, sweet, drink, dish
  dish_type text,      -- для сохранённых блюд: salad, garnish, soup, main, porridge, dessert, other
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now()
);

-- Параметры и нормы каждого человека
create table if not exists profiles (
  id uuid primary key default auth.uid() references auth.users on delete cascade,
  name text,
  sex text check (sex in ('m', 'f')),
  birth_year int,
  height_cm numeric,
  activity numeric not null default 1.375,
  goal text not null default 'maintain' check (goal in ('lose', 'maintain', 'gain')),
  target_weight numeric,
  weekly_rate numeric not null default 0.5,
  overrides jsonb not null default '{}',  -- нормы, заданные вручную
  targets jsonb,                          -- итоговые дневные нормы (считает приложение)
  updated_at timestamptz not null default now()
);

-- Дневник питания: питательные вещества сохраняются на момент записи
create table if not exists entries (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  day date not null,
  meal text,
  food_id bigint references foods on delete set null,
  name text not null,
  grams numeric not null,
  kcal numeric not null default 0,
  protein numeric not null default 0,
  fat numeric not null default 0,
  carbs numeric not null default 0,
  fiber numeric not null default 0,
  chol numeric not null default 0,
  satfat numeric not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists entries_user_day on entries (user_id, day);

-- Вес и обхваты
create table if not exists measurements (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  day date not null,
  weight numeric, waist numeric, chest numeric, hips numeric, thigh numeric, arm numeric,
  unique (user_id, day)
);

-- Физическая активность
create table if not exists activities (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  day date not null,
  kind text not null,
  minutes numeric,
  kcal numeric not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists activities_user_day on activities (user_id, day);

-- Явные права для API (в новых проектах Supabase таблицы не открываются автоматически)
grant select, insert, update, delete on foods, profiles, entries, measurements, activities to authenticated;
grant usage, select on all sequences in schema public to authenticated;
revoke all on foods, profiles, entries, measurements, activities from anon;

-- Доступ: только вошедшие пользователи. Продукты и рецепты общие, дневники личные.
alter table foods enable row level security;
alter table profiles enable row level security;
alter table entries enable row level security;
alter table measurements enable row level security;
alter table activities enable row level security;

drop policy if exists foods_all on foods;
create policy foods_all on foods for all to authenticated using (true) with check (true);

drop policy if exists profiles_read on profiles;
create policy profiles_read on profiles for select to authenticated using (true);
drop policy if exists profiles_own on profiles;
create policy profiles_own on profiles for all to authenticated using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists entries_own on entries;
create policy entries_own on entries for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists measurements_own on measurements;
create policy measurements_own on measurements for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists activities_own on activities;
create policy activities_own on activities for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Сводка за день для виджета
create or replace function day_summary(d date)
returns json language sql stable security invoker as $$
  select json_build_object(
    'name', (select name from profiles where id = auth.uid()),
    'targets', (select targets from profiles where id = auth.uid()),
    'burned', (select coalesce(sum(kcal), 0) from activities where user_id = auth.uid() and day = d),
    'totals', (
      select json_build_object(
        'kcal', coalesce(sum(kcal), 0), 'protein', coalesce(sum(protein), 0),
        'fat', coalesce(sum(fat), 0), 'carbs', coalesce(sum(carbs), 0),
        'fiber', coalesce(sum(fiber), 0), 'chol', coalesce(sum(chol), 0),
        'satfat', coalesce(sum(satfat), 0))
      from entries where user_id = auth.uid() and day = d)
  );
$$;
grant execute on function day_summary(date) to authenticated;
