// node tools/make-seed.mjs > supabase/seed.sql
import { FOODS } from "./foods-seed.js";

const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const n = (v) => (v == null ? "null" : String(v));
const rows = FOODS.map(([name, al, kcal, p, f, c, fib, chol, sfa, pc, pt]) => {
  const aliases = al ? al.split("|").map((a) => a.trim()).filter(Boolean) : [];
  const arr = "array[" + aliases.map(q).join(",") + "]::text[]";
  return `(${q(name)}, ${arr}, ${kcal}, ${p}, ${f}, ${c}, ${fib}, ${chol}, ${sfa}, ${n(pc)}, ${n(pt)})`;
});
console.log(`-- Стартовая база продуктов (${FOODS.length} шт.). Значения на 100 г. Можно запускать повторно.
insert into foods (name, aliases, kcal, protein, fat, carbs, fiber, chol, satfat, piece_g, portion_g) values
${rows.join(",\n")}
on conflict (name) do nothing;`);
