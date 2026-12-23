-- 005: отметки приёмов пищи, поставленные вручную, отличаются от выведенных из истории.
-- Ручные строгие, автоматические приложение дополняет по истории. Без удалений, повторный запуск безопасен.
alter table foods add column if not exists meals_manual boolean not null default false;
select count(*) filter (where meals is not null) as with_marks, count(*) filter (where meals_manual) as manual from foods;
