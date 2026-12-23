-- 004: к каким приёмам пищи подходит продукт («Часто едите» показывает только подходящие).
-- Без удалений. Повторный запуск безопасен: отметки ставятся только тем, у кого их ещё нет.
alter table foods add column if not exists meals text[];

-- Начальные отметки из истории дневников: приём, в который продукт ели
-- хотя бы 2 раза или в четверти и больше всех случаев.
with uses as (
  select food_id, meal, count(*) as n
  from entries
  where food_id is not null and meal is not null
  group by food_id, meal
), tot as (
  select food_id, sum(n) as total from uses group by food_id
), picked as (
  select u.food_id, array_agg(u.meal order by
           array_position(array['Завтрак','Обед','Ужин','Перекус'], u.meal)) as meals
  from uses u join tot t using (food_id)
  where u.n >= 2 or u.n::numeric / t.total >= 0.25
  group by u.food_id
)
update foods f set meals = p.meals
from picked p
where f.id = p.food_id and f.meals is null;

-- Что получилось: продукт и его приёмы пищи.
select name, meals from foods where meals is not null order by name;
