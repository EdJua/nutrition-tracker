// node tools/make-seed.mjs > supabase/seed.sql
// Группа продукта берётся из раздела-комментария в foods-seed.js, с уточнениями ниже.
import fs from "fs";
import { FOODS } from "./foods-seed.js";

const SECTION = { "Крупы и гарниры": "grain", "Мясо, птица, субпродукты": "meat", "Рыба и морепродукты": "fish", "Яйца": "egg", "Молочное": "dairy",
  "Масла и соусы": "fat", "Орехи, семена, бобовые": "nuts", "Овощи": "veg", "Фрукты и ягоды": "fruit", "Сладкое и перекусы": "sweet",
  "Напитки (на 100 мл)": "drink", "Готовые блюда": "dish" };
const EXTRA = { "Блины": "dish", "Сырники": "dish", "Пельмени": "dish", "Вареники с картофелем": "dish", "Котлета домашняя": "dish", "Омлет": "dish",
  "Овсяная каша на воде": "dish", "Овсяная каша на молоке": "dish", "Рисовая каша на молоке": "dish", 
  "Картофель фри": "dish", "Капуста тушёная": "dish", "Шашлык из свинины": "dish", "Говядина тушёная": "meat",
  "Фасоль консервированная": "legume", "Нут варёный": "legume", "Чечевица варёная": "legume", "Горошек зелёный консервированный": "legume", "Тофу": "legume", "Хумус": "legume",
  "Куриная грудка отварная": "meat", "Куриная грудка жареная": "meat", "Куриная грудка тушёная": "meat", "Куриная грудка на гриле": "meat", "Куриное бедро отварное": "meat", "Куриное бедро жареное": "meat", "Куриное бедро тушёное": "meat", "Индейка филе отварное": "meat", "Индейка филе запечённое": "meat", "Индейка филе тушёное": "meat", "Говядина отварная": "meat", "Говядина запечённая": "meat", "Свинина жареная": "meat", "Свинина запечённая": "meat", "Свинина тушёная": "meat",
  "Картофель запечённый": "grain", "Картофель жареный": "grain", "Картофельное пюре": "grain",
  "Мороженое пломбир": "sweet", "Сгущёнка": "sweet", "Сывороточный протеин": "sweet" };
export function seedCategories() {
  const map = {};
  let cur = null;
  for (const line of fs.readFileSync(new URL("./foods-seed.js", import.meta.url), "utf8").split("\n")) {
    const c = line.match(/^\s*\/\/ (.+)$/); if (c && SECTION[c[1].trim()]) { cur = SECTION[c[1].trim()]; continue; }
    const n = line.match(/^\s*\["([^"]+)"/); if (n) map[n[1]] = EXTRA[n[1]] || cur;
  }
  return map;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const cat = seedCategories();
  const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
  const n = (v) => (v == null ? "null" : String(v));
  const rows = FOODS.map(([name, al, kcal, p, f, c, fib, chol, sfa, pc, pt]) => {
    const aliases = al ? al.split("|").map((a) => a.trim()).filter(Boolean) : [];
    const arr = "array[" + aliases.map(q).join(",") + "]::text[]";
    return `(${q(name)}, ${arr}, ${kcal}, ${p}, ${f}, ${c}, ${fib}, ${chol}, ${sfa}, ${n(pc)}, ${n(pt)}, ${q(cat[name])})`;
  });
  console.log(`-- Стартовая база продуктов (${FOODS.length} шт.). Значения на 100 г. Можно запускать повторно.
insert into foods (name, aliases, kcal, protein, fat, carbs, fiber, chol, satfat, piece_g, portion_g, category) values
${rows.join(",\n")}
on conflict (name) do update set category = coalesce(foods.category, excluded.category);`);
}
