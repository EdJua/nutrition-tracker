// Разбор свободного текста, нормы и рекомендации. Без зависимостей: работает и в браузере, и в node.

export const NUTRIENTS = [
  { key: "kcal", label: "Калории", unit: "ккал", type: "range", color: "#257de0" },
  { key: "protein", label: "Белки", unit: "г", type: "min", color: "#6a4ce2" },
  { key: "fat", label: "Жиры", unit: "г", type: "range", color: "#f2a600" },
  { key: "carbs", label: "Углеводы", unit: "г", type: "range", color: "#00b894" },
  { key: "fiber", label: "Клетчатка", unit: "г", type: "min", color: "#008a17" },
  { key: "satfat", label: "Насыщ. жиры", unit: "г", type: "max", color: "#f47230" },
  { key: "chol", label: "Холестерин", unit: "мг", type: "max", color: "#ee7fac" },
];
export const NKEYS = NUTRIENTS.map((n) => n.key);

// ---------- Текст ----------
export const norm = (s) =>
  String(s || "").toLowerCase().replace(/ё/g, "е").replace(/(\d),(\d)/g, "$1.$2").replace(/[«»"()!?]/g, " ").replace(/\s+/g, " ").trim();

const STOP = new Set(["с", "со", "и", "на", "в", "во", "из", "под", "к"]);
const stem = (w) => {
  let s = w.replace(/(ами|ями|ого|его|ому|ему|ом|ем|ой|ей|ам|ям|ах|ях|ов|ев|ую|юю|ая|яя|ое|ее|ые|ие|ый|ий|ых|их)$/, "");
  if (s.length < 3) s = w;
  const t = s.replace(/[аеиоуыэюяйь]+$/, "");
  return t.length >= 3 ? t : s;
};
const words = (s) => norm(s).replace(/[^a-zа-я0-9%.-]+/g, " ").replace(/(?<!\d)\.|\.(?!\d)/g, " ").split(" ").filter((w) => w && !STOP.has(w) && !/^\d+(\.\d+)?$/.test(w));

function wordMatch(a, b) {
  const sa = stem(a), sb = stem(b);
  if (sa.length < 3 || sb.length < 3) return a === b ? 1 : 0;
  return sa === sb ? 1 : sa.startsWith(sb) || sb.startsWith(sa) ? 0.8 : 0;
}
const bestMatch = (w, list) => list.reduce((m, c) => Math.max(m, wordMatch(w, c)), 0);

// Индекс для поиска: [{food, variants: [{text, words}]}]
export function buildIndex(foods) {
  return foods.map((f) => ({
    food: f,
    variants: [f.name, ...(f.aliases || [])].map((t) => ({ text: norm(t), words: words(t) })),
  }));
}

function scoreVariant(qText, qWords, v) {
  if (qText === v.text) return 3;
  if (!qWords.length || !v.words.length) return 0;
  const qm = qWords.reduce((s, w) => s + bestMatch(w, v.words), 0);
  if (!qm) return 0;
  const cm = v.words.reduce((s, c) => s + bestMatch(c, qWords), 0);
  const neg = v.words.includes("без") && !qWords.includes("без") ? 0.25 : 0;
  // проценты в названии (молоко 2,5%) должны совпасть точно
  const qPct = qText.match(/\d+(?:[.,]\d+)?%/), vPct = v.text.match(/\d+(?:[.,]\d+)?%/);
  const pct = qPct ? (vPct && vPct[0].replace(",", ".") === qPct[0].replace(",", ".") ? 0.2 : -0.3) : 0;
  return (qm / qWords.length) * 0.7 + (cm / v.words.length) * 0.3 + pct - neg;
}

export function searchFoods(index, query, limit = 6) {
  const qText = norm(query), qWords = words(query);
  const res = [];
  for (const it of index) {
    let best = 0, exact = false;
    for (const v of it.variants) {
      const s = scoreVariant(qText, qWords, v);
      if (s > best) best = s;
      if (s === 3 && v === it.variants[0]) exact = true;
    }
    // домашние рецепты важнее общих блюд с похожим названием
    if (it.food.kind === "recipe" && best >= 0.7) best += 2.5;
    if (best > 0) res.push({ food: it.food, score: best + (exact ? 0.1 : 0) });
  }
  res.sort((a, b) => b.score - a.score || (b.food.kind === "recipe") - (a.food.kind === "recipe") || a.food.name.length - b.food.name.length);
  return res.slice(0, limit);
}

const NUMWORDS = { "пол": 0.5, "половина": 0.5, "половинка": 0.5, "полторы": 1.5, "полтора": 1.5, "один": 1, "одна": 1, "одно": 1, "два": 2, "две": 2, "три": 3, "четыре": 4, "пять": 5, "шесть": 6 };
const UNITS = [
  [/^(кг|килограмм\S*)$/, "kg"], [/^(г|гр|грамм\S*)$/, "g"], [/^(мл|миллилитр\S*)$/, "g"], [/^(л|литр\S*)$/, "kg"],
  [/^(шт\S*|штук\S*)$/, "pc"], [/^(ломт\S*|кус\S*|долька|дольки)$/, "slice"],
  [/^(стл|столов\S*|ст)$/, "tbsp"], [/^(чл|чайн\S*)$/, "tsp"], [/^ложк\S*$/, "tbsp"],
  [/^стакан\S*$/, "glass"], [/^(круж\S*|чашк\S*)$/, "cup"], [/^тарел\S*$/, "plate"], [/^порци\S*$/, "portion"],
];
const UNIT_G = { g: 1, kg: 1000, tbsp: 15, tsp: 5, glass: 200, cup: 250, plate: 300 };

function unitOf(w) {
  if (!w) return null;
  for (const [re, u] of UNITS) if (re.test(w)) return u;
  return null;
}

// "150 г гречки" | "гречка 150" | "2 яйца" | "полтарелки борща" -> {name, qty, unit}
export function parseItem(raw) {
  let s = norm(raw).replace(/(\d),(\d)/g, "$1.$2");
  s = s.replace(/(\d)(кг|гр|г|мл|л|шт)(?![а-я])/g, "$1 $2").replace(/(?<![а-я])пол(?=(стакан|тарел|порци|круж|чашк|ложк|банан|яблок|авокад|грейпфрут|батон|плитк))/g, "пол ");
  s = s.replace(/(?<![а-я])(ст|ч)\. ?л\.?/g, "$1л");
  const toks = s.split(" ").filter(Boolean);
  let qty = null, unit = null;
  const used = new Set();
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    let v = null;
    if (/^\d+(\.\d+)?$/.test(t)) v = parseFloat(t);
    else if (NUMWORDS[t] != null && !(t === "пол" && i === toks.length - 1)) v = NUMWORDS[t];
    if (v == null) continue;
    if (/%$/.test(toks[i + 1] || "")) continue;
    let u = unitOf(toks[i + 1]);
    if (u) used.add(i + 1);
    else if ((toks[i + 1] || "").startsWith("ложк") && unitOf(toks[i + 2])) { u = unitOf(toks[i + 2]); used.add(i + 1); }
    used.add(i);
    qty = v; unit = u;
    if (/\d/.test(t)) break; // цифра надёжнее слова
  }
  // «стакан кефира», «тарелка борща»: единица без числа
  if (qty == null && unitOf(toks[0]) && toks.length > 1) { qty = 1; unit = unitOf(toks[0]); used.add(0); }
  const name = toks.filter((_, i) => !used.has(i)).join(" ").replace(/(?<![а-я])ложк[а-я]*/g, "").replace(/\s+/g, " ").trim();
  return { name, qty, unit };
}

export function gramsFor(food, qty, unit) {
  const pc = Number(food.piece_g) || null, pt = Number(food.portion_g) || null;
  if (qty == null) return pc || pt || 100;
  if (unit === "pc" || unit === "slice") return qty * (pc || pt || 100);
  if (unit === "portion") return qty * (pt || pc || 100);
  if (unit && UNIT_G[unit]) return qty * UNIT_G[unit];
  // без единиц: мелкое число — штуки или порции, крупное — граммы
  if (qty < 10) return qty * (pc || pt || 100);
  return qty;
}

export function splitInput(text) {
  return String(text || "")
    .split(/\n|;|,(?!\d)|\s\+\s/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseOne(index, raw) {
  const { name, qty, unit } = parseItem(raw);
  const hits = name ? searchFoods(index, name, 6) : [];
  const ok = hits.length && hits[0].score >= 0.45;
  const food = ok ? hits[0].food : null;
  return { raw, name, qty, unit, food, score: ok ? hits[0].score : 0, alts: hits.map((h) => h.food), grams: food ? Math.round(gramsFor(food, qty, unit)) : qty && (!unit || unit === "g") ? qty : null };
}

export function parseText(index, text) {
  const out = [];
  for (const chunk of splitInput(text)) {
    // «и» делит, только если целиком это не название из базы («Орзо с цуккини и брокколи»)
    const byAnd = chunk.split(/\s+и\s+(?=\S)/);
    if (byAnd.length > 1 && parseOne(index, chunk).score < 1.5) { out.push(...parseText(index, byAnd.join("\n"))); continue; }
    const raw = chunk;
    const whole = parseOne(index, raw);
    // «чай с сахаром», «пельмени 250 со сметаной 20»: делим, если обе части узнаются лучше
    const parts = raw.split(/\s+(?:с|со)\s+/i);
    if (parts.length === 2 && whole.score < 1.5) {
      const a = parseOne(index, parts[0]), b = parseOne(index, parts[1]);
      if (a.score >= 0.9 && b.score >= 0.9) { out.push(a, b); continue; }
    }
    out.push(whole);
  }
  return out;
}

export function nutrientsFor(food, grams) {
  const k = grams / 100, out = {};
  for (const n of NKEYS) out[n] = Math.round((Number(food[n]) || 0) * k * 10) / 10;
  return out;
}

export function sumRows(rows) {
  const t = Object.fromEntries(NKEYS.map((k) => [k, 0]));
  for (const r of rows) for (const k of NKEYS) t[k] += Number(r[k]) || 0;
  return t;
}

// Рецепт: [{food, grams}] + вес готового блюда -> значения на 100 г
export function recipePer100(items, cookedG) {
  const tot = sumRows(items.map((i) => nutrientsFor(i.food, i.grams)));
  const raw = items.reduce((s, i) => s + i.grams, 0);
  const w = Number(cookedG) || raw;
  const out = {};
  for (const k of NKEYS) out[k] = w ? Math.round((tot[k] / w) * 1000) / 10 : 0;
  return { per100: out, rawWeight: raw, total: tot };
}

// ---------- Нормы ----------
export const ACTIVITY = [
  [1.2, "Сидячий образ жизни"], [1.375, "Немного движения (1–3 тренировки)"],
  [1.55, "Умеренно активный (3–5 тренировок)"], [1.725, "Очень активный (6–7 тренировок)"],
];

export function computeTargets(p, weight) {
  const h = Number(p.height_cm) || 170;
  // вес неизвестен: берём вес при ИМТ 22 для этого роста
  const w = Number(weight) || Math.round(22 * (h / 100) ** 2);
  const age = p.birth_year ? new Date().getFullYear() - p.birth_year : 35;
  const bmr = 10 * w + 6.25 * h - 5 * age + (p.sex === "f" ? -161 : 5);
  const tdee = bmr * (Number(p.activity) || 1.375);
  const rate = Number(p.weekly_rate) || 0.5;
  let kcal = tdee;
  if (p.goal === "lose") kcal = tdee - Math.min((rate * 7700) / 7, tdee * 0.25);
  if (p.goal === "gain") kcal = tdee + Math.min((rate * 7700) / 7, tdee * 0.15);
  kcal = Math.max(kcal, p.sex === "f" ? 1200 : 1500);
  kcal = Math.round(kcal / 10) * 10;
  const protein = Math.round(w * (p.goal === "maintain" ? 1.3 : 1.6));
  const fat = Math.round((kcal * 0.3) / 9);
  const carbs = Math.max(50, Math.round((kcal - protein * 4 - fat * 9) / 4));
  const t = { kcal, protein, fat, carbs, fiber: Math.max(25, Math.round((kcal / 1000) * 14)), satfat: Math.round((kcal * 0.1) / 9), chol: 300, bmr: Math.round(bmr), tdee: Math.round(tdee) };
  for (const [k, v] of Object.entries(p.overrides || {})) if (NKEYS.includes(k) && Number(v) > 0) t[k] = Number(v);
  t.weightEstimated = !Number(weight);
  return t;
}

// Состояние шкалы: доля, цвет-статус, подпись
export function barState(n, eaten, target) {
  const pct = target ? eaten / target : 0;
  const diff = target - eaten;
  const fmt = (v) => (Math.abs(v) >= 10 ? Math.round(v) : Math.round(v * 10) / 10);
  let status = "under", note;
  if (n.type === "max") {
    status = pct > 1 ? "over" : pct > 0.85 ? "warn" : "ok";
  } else if (n.type === "min") {
    status = pct >= 1 ? "good" : "under";
  } else {
    status = pct > 1.1 ? "over" : pct >= 0.9 ? "good" : "under";
  }
  note = diff >= 0 ? `осталось ${fmt(diff)}` : n.type === "min" ? `норма +${fmt(-diff)}` : `перебор ${fmt(-diff)}`;
  return { pct, status, note, eaten: fmt(eaten), target: fmt(target) };
}

// ---------- Аналитика и рекомендации ----------
export function linearRate(points) {
  // points: [{t: ms, v}], результат: изменение за неделю
  if (points.length < 2) return null;
  const n = points.length, mx = points.reduce((s, p) => s + p.t, 0) / n, my = points.reduce((s, p) => s + p.v, 0) / n;
  let num = 0, den = 0;
  for (const p of points) { num += (p.t - mx) * (p.v - my); den += (p.t - mx) ** 2; }
  return den ? (num / den) * 7 * 864e5 : null;
}

export function topSources(entries, key, limit = 3) {
  const m = new Map();
  for (const e of entries) m.set(e.name, (m.get(e.name) || 0) + (Number(e[key]) || 0));
  return [...m.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, limit).map(([k]) => k);
}

export function recommendations({ profile, targets, days, entries, weights }) {
  const out = [];
  const logged = days.filter((d) => d.kcal > 0);
  if (!logged.length) return [{ level: "info", text: "За этот период записей нет. Начните с одного приёма пищи в день, этого уже хватит для первых выводов." }];
  const avg = sumRows(logged);
  for (const k of NKEYS) avg[k] /= logged.length;
  const p = (k) => avg[k] / targets[k];
  if (logged.length < days.length * 0.7) out.push({ level: "info", text: `Записи есть за ${logged.length} из ${days.length} дней. Выводы точнее, когда дни без пропусков.` });
  const rate = linearRate(weights.map((w) => ({ t: Date.parse(w.day), v: Number(w.weight) })));
  const lastW = weights.length ? Number(weights[weights.length - 1].weight) : null;
  if (p("kcal") > 1.1) out.push({ level: "warn", text: `Калорий в среднем ${Math.round(avg.kcal)} в день, это на ${Math.round(avg.kcal - targets.kcal)} больше нормы.` });
  else if (p("kcal") < 0.8) out.push({ level: "warn", text: `Калорий в среднем ${Math.round(avg.kcal)}, заметно меньше нормы. Сильный дефицит мешает держать режим и сохранять мышцы.` });
  else out.push({ level: "good", text: `Калории в норме: в среднем ${Math.round(avg.kcal)} из ${targets.kcal}.` });
  if (p("protein") < 0.9) out.push({ level: "warn", text: `Белка в среднем ${Math.round(avg.protein)} г из ${targets.protein}. Добавьте творог, греческий йогурт, яйца, курицу или рыбу.` });
  if (p("fiber") < 0.8) out.push({ level: "warn", text: `Клетчатки ${Math.round(avg.fiber)} г из ${targets.fiber}. Помогут овощи к каждому приёму, бобовые, цельнозерновой хлеб, ягоды.` });
  if (p("satfat") > 1) out.push({ level: "warn", text: `Насыщенных жиров ${Math.round(avg.satfat)} г при лимите ${targets.satfat}. Больше всего дают: ${topSources(entries, "satfat").join(", ")}.` });
  if (p("chol") > 1) out.push({ level: "warn", text: `Холестерина ${Math.round(avg.chol)} мг при лимите ${targets.chol}. Главные источники: ${topSources(entries, "chol").join(", ")}.` });
  if (rate != null && weights.length >= 3) {
    const span = (Date.parse(weights[weights.length - 1].day) - Date.parse(weights[0].day)) / 864e5;
    if (span >= 10) {
      const r = Math.round(rate * 100) / 100;
      if (profile.goal === "lose" && rate > -0.1) out.push({ level: "warn", text: `Вес почти не меняется (${r >= 0 ? "+" : ""}${r} кг в неделю). Проверьте, все ли перекусы и напитки записаны, или снизьте норму на 100–150 ккал.` });
      else if (profile.goal === "lose" && lastW && -rate > lastW * 0.01) out.push({ level: "warn", text: `Вес уходит быстро: ${r} кг в неделю. Безопаснее не больше 1% веса в неделю.` });
      else if (profile.goal === "lose") out.push({ level: "good", text: `Вес снижается на ${-r} кг в неделю, это хороший темп.` });
      else if (profile.goal === "gain" && rate < 0.05) out.push({ level: "warn", text: `Вес не растёт (${r} кг в неделю). Добавьте 150–200 ккал в день.` });
      else if (profile.goal === "maintain" && Math.abs(rate) > 0.25) out.push({ level: "warn", text: `Вес смещается на ${r} кг в неделю, хотя цель удержать его.` });
    }
  }
  return out;
}

// Что съесть, чтобы закрыть остаток дня
export function suggestForRemaining(foods, remaining) {
  if (remaining.kcal < 120) return [];
  const needP = remaining.protein > 15, needF = remaining.fiber > 8;
  return foods
    .filter((f) => {
      const k = Number(f.kcal);
      if (f.kind === "recipe" || k < 20) return false;
      const dense = (Number(f.protein) / k) * 100 >= 8 || (Number(f.fiber) / k) * 100 >= 2;
      return dense && Number(f.satfat) * 9 <= k * 0.1;
    })
    .map((f) => {
      const g = Math.min(Number(f.portion_g) || 150, (remaining.kcal / Number(f.kcal)) * 100);
      const n = nutrientsFor(f, g);
      let s = 0;
      if (needP) s += Math.min(n.protein, remaining.protein) / Math.max(remaining.protein, 1);
      if (needF) s += Math.min(n.fiber, remaining.fiber) / Math.max(remaining.fiber, 1);
      if (n.satfat > Math.max(remaining.satfat, 0)) s -= 1;
      if (n.chol > Math.max(remaining.chol, 0)) s -= 1;
      return { food: f, grams: Math.round(g / 10) * 10, n, s };
    })
    .filter((x) => x.s > 0.25 && x.grams >= 30)
    .sort((a, b) => b.s - a.s)
    .slice(0, 3);
}

export function mealByHour(h) {
  return h < 11 ? "Завтрак" : h < 16 ? "Обед" : h < 21 ? "Ужин" : "Перекус";
}
export const MEALS = ["Завтрак", "Обед", "Ужин", "Перекус"];

// MET для оценки расхода энергии
export const ACTS = [
  ["Ходьба", 3.5], ["Быстрая ходьба", 4.5], ["Бег", 9], ["Велосипед", 7], ["Плавание", 7], ["Силовая тренировка", 5],
  ["Йога / растяжка", 2.5], ["Фитнес / кардио", 6.5], ["Игры с мячом", 7], ["Лыжи", 8], ["Работа по дому / саду", 3.5],
];
export const actKcal = (met, minutes, weight) => Math.round(met * (Number(weight) || 70) * (minutes / 60));

// ---------- Даты ----------
export const isoDay = (d = new Date()) => {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 10);
};
export const addDays = (iso, n) => {
  const d = new Date(iso + "T12:00:00");
  d.setDate(d.getDate() + n);
  return isoDay(d);
};

// «Собрать блюдо»: без общей массы берём веса как есть (у кого веса нет — обычная порция).
// С общей массой: вписанный вес — точное количество (масло 10 г), остаток массы делят поровну
// ингредиенты без веса. Если вес вписан у всех, они пересчитываются пропорционально до общей массы.
export function composeDish(items, total) {
  const list = items.filter((i) => i.food);
  const t = Number(total) || 0;
  if (!t) return list.map((i) => ({ ...i, grams: Math.round(i.grams) }));
  const fixed = list.filter((i) => i.explicit).reduce((a, i) => a + i.grams, 0);
  const free = list.filter((i) => !i.explicit).length;
  let out;
  if (free) {
    const share = Math.max(t - fixed, 0) / free;
    out = list.map((i) => ({ ...i, grams: Math.round(i.explicit ? i.grams : share) }));
  } else {
    out = list.map((i) => ({ ...i, grams: Math.round((i.grams / (fixed || 1)) * t) }));
  }
  // поправка округления, чтобы сумма совпала с общей массой
  const diff = t - out.reduce((a, x) => a + x.grams, 0);
  if (out.length && Math.abs(diff) < out.length) { const big = out.reduce((m, x) => (x.grams > m.grams ? x : m)); big.grams += diff; }
  return out;
}

// ---------- Группы продуктов и типы блюд ----------
export const CATEGORIES = [
  ["veg", "Овощи и зелень"], ["fruit", "Фрукты и ягоды"], ["grain", "Крупы, картофель, хлеб"], ["meat", "Мясо и птица"],
  ["fish", "Рыба и морепродукты"], ["egg", "Яйца"], ["dairy", "Молочное и сыр"], ["fat", "Масла и соусы"], ["nuts", "Орехи и семена"],
  ["legume", "Бобовые"], ["sweet", "Сладкое и перекусы"], ["drink", "Напитки"], ["dish", "Готовые блюда"],
];
export const DISH_TYPES = [
  { key: "salad", label: "Салат", groups: ["veg", "legume", "egg", "dairy", "fat", "nuts", "fish", "meat"] },
  { key: "garnish", label: "Гарнир", groups: ["grain", "veg", "legume", "fat"], cooked: true },
  { key: "soup", label: "Первое", groups: ["veg", "meat", "grain", "legume", "fish", "fat", "dairy"] },
  { key: "main", label: "Второе", groups: ["meat", "fish", "egg", "veg", "fat", "dairy", "grain"], cooked: true },
  { key: "porridge", label: "Завтрак", groups: ["grain", "dairy", "fruit", "nuts", "egg", "sweet"] },
  { key: "dessert", label: "Десерт", groups: ["fruit", "dairy", "sweet", "nuts"] },
  { key: "other", label: "Другое", groups: null },
];

// Подсказки ингредиентов: продукты нужных групп, сначала те, что чаще берёте в этот тип блюда
// Сырое, сухое, полуфабрикат: в гарнир и второе не предлагаем (поиском найти можно)
export function isRaw(f) {
  return /(^|\s)(сыр(ой|ая|ое|ые)|сух(ой|ая|ое|ие)|мука|фарш)(\s|$)/i.test(f.name) || /^(мука|фарш|овсяные хлопья)/i.test(f.name);
}

export function suggestIngredients(foods, typeKey, usage = {}, excludeIds = new Set(), allowRaw = false) {
  const t = DISH_TYPES.find((d) => d.key === typeKey) || DISH_TYPES[DISH_TYPES.length - 1];
  const order = t.groups || CATEGORIES.map(([k]) => k).filter((k) => k !== "dish");
  return foods
    .filter((f) => f.kind !== "recipe" && !excludeIds.has(f.id) && (order.includes(f.category) || (usage[f.id] || 0) > 0))
    .filter((f) => allowRaw || !t.cooked || !isRaw(f) || (usage[f.id] || 0) > 0)
    .sort((a, b) => (usage[b.id] || 0) - (usage[a.id] || 0) || order.indexOf(a.category) - order.indexOf(b.category) || a.name.localeCompare(b.name, "ru"));
}

// Частота ингредиентов в сохранённых блюдах каждого типа
export function dishUsage(foods, local = {}) {
  const byName = new Map(foods.map((f) => [norm(f.name), f.id]));
  const out = {};
  for (const r of foods) {
    if (r.kind !== "recipe" || !r.dish_type || !Array.isArray(r.ingredients)) continue;
    const u = (out[r.dish_type] ||= {});
    for (const i of r.ingredients) {
      const id = i.food_id ?? byName.get(norm(i.name));
      if (id != null) u[id] = (u[id] || 0) + 1;
    }
  }
  for (const [type, m] of Object.entries(local)) for (const [id, n] of Object.entries(m)) (out[type] ||= {})[id] = (out[type][id] || 0) + n;
  return out;
}
