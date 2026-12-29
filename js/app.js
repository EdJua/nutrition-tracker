import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import * as N from "./nutrition.js?v=2026-12-29.070358";

// Версия кода. tools/release.sh обновляет её здесь и в version.json при каждом выпуске.
const APP_VERSION = "2026-12-29.070358";

const $ = (s, el = document) => el.querySelector(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const r1 = (v) => Math.round((Number(v) || 0) * 10) / 10;
const r0 = (v) => Math.round(Number(v) || 0);
const app = $("#app");

// ---------- Иконки: один линейный набор ----------
const ICONS = {
  camera: '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/>',
  left: '<path d="M15 6l-6 6 6 6"/>', right: '<path d="M9 6l6 6-6 6"/>',
  down: '<path d="M6 9l6 6 6-6"/>', up: '<path d="M6 15l6-6 6 6"/>',
};
const icon = (n) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;

// ---------- Плавные раскрытия ----------
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
function animateHeight(el, change, done) {
  const a = el.offsetHeight;
  change();
  const b = el.offsetHeight;
  if (still() || a === b || !el.animate) { done?.(); return; }
  el.style.overflow = "hidden";
  el.animate({ height: [a + "px", b + "px"] }, { duration: 220, easing: "ease-out" }).onfinish = () => { el.style.overflow = ""; done?.(); };
}
function smoothDetails(d) {
  const sum = d.querySelector("summary");
  if (!sum) return;
  sum.onclick = (e) => {
    e.preventDefault();
    if (d.dataset.anim) return;
    d.dataset.anim = "1";
    const end = () => delete d.dataset.anim;
    if (!d.open) return animateHeight(d, () => (d.open = true), end);
    // сворачиваем: анимируем до высоты заголовка, потом закрываем
    animateHeight(d, () => (d.open = false), () => end());
  };
}

const S = {
  sb: null, user: null, profile: null, targets: null, weight: null,
  foods: [], index: [], day: N.isoDay(), tab: "today", entries: [], acts: [], freq: [],
  meal: N.mealByHour(new Date().getHours()), rows: [], activeRow: null, freq: [], hist: null, period: 7, openMeals: new Set(),
};

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2400);
}
async function q(promise) {
  const { data, error } = await promise;
  if (error) { toast("Ошибка: " + error.message); throw error; }
  return data;
}
// Запись в foods; если в базе ещё нет новых колонок (не выполнено обновление 2), пишем без них
const mealsFrom = (form) => { const m = N.MEALS.filter((x) => form["meal_" + x]?.checked); return m.length ? m : null; };
// Отметки становятся ручными, только если человек их поменял (или они уже были ручными).
const mealsRow = (form, f) => {
  const meals = mealsFrom(form);
  const same = JSON.stringify(meals || []) === JSON.stringify(f?.meals || []);
  return { meals, meals_manual: !!f?.meals_manual || !same };
};
async function foodsWrite(row, build) {
  let { data, error } = await build(row);
  if (error && /meals/.test(error.message || "")) { // обновление 4 ещё не выполнено
    const { meals, meals_manual, ...rest } = row; row = rest;
    ({ data, error } = await build(row));
  }
  if (error && /category|dish_type/.test(error.message || "")) {
    const { category, dish_type, ...rest } = row;
    ({ data, error } = await build(rest));
    if (!error) toast("Выполните в Supabase файл обновления 2, чтобы сохранялись группы продуктов");
  }
  if (error) { toast("Ошибка: " + error.message); throw error; }
  return data;
}
async function fetchAll(build) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const rows = await q(build().range(from, from + 999));
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

// ---------- Запуск ----------
function config() {
  const c = window.NUTRI_CONFIG || {};
  return { url: c.supabaseUrl || localStorage.getItem("sbUrl") || "", key: c.supabaseKey || localStorage.getItem("sbKey") || "" };
}

async function boot() {
  const { url, key } = config();
  if (!url || !key) return renderSetup();
  S.sb = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true,
    // без общей блокировки вкладок: на iPhone после сна она иногда не отпускается, и все запросы висят
    lock: (_name, _timeout, fn) => fn() } });
  // Ссылка из письма «сброс пароля»: показать форму нового пароля
  if (/type=recovery/.test(location.hash + location.search)) S.recovery = true;
  S.sb.auth.onAuthStateChange((ev) => { if (ev === "PASSWORD_RECOVERY") { S.recovery = true; renderNewPassword(); } });
  const { data } = await S.sb.auth.getSession();
  if (S.recovery && data.session) return renderNewPassword();
  if (!data.session) return renderLogin();
  S.user = data.session.user;
  await loadBase();
  if (!S.profile || !S.profile.height_cm) return renderProfile(true);
  S.rows = loadRows();
  S.rows.forEach(parseRow);
  const add = new URLSearchParams(location.search).get("add"); // «Команды» на iPhone: ?add=гречка 150
  if (add) { S.rows = S.rows.filter((r) => r.text.trim()); for (const p of N.parseText(S.index, add)) { const r = newRow(p.raw); parseRow(r); S.rows.push(r); } saveRows(); history.replaceState(null, "", location.pathname); }
  $("#tabs").hidden = false;
  go(location.hash.slice(1) || "today");
}

function renderSetup() {
  app.innerHTML = `<div class="card"><h1>Подключение к базе</h1>
    <p class="muted small">Один раз на этом устройстве. Данные берутся в Supabase: Project Settings → API.</p>
    <label class="f">Project URL<input id="u" placeholder="https://xxxx.supabase.co" autocomplete="off"></label>
    <label class="f">anon / publishable key<input id="k" autocomplete="off"></label>
    <button class="primary wide" id="go">Сохранить</button></div>`;
  $("#go").onclick = () => {
    localStorage.setItem("sbUrl", $("#u").value.trim().replace(/\/$/, ""));
    localStorage.setItem("sbKey", $("#k").value.trim());
    boot();
  };
}

function renderLogin() {
  app.innerHTML = `<div class="card"><h1>Вход</h1>
    <label class="f">Email<input id="e" type="email" autocomplete="username"></label>
    <label class="f">Пароль<input id="p" type="password" autocomplete="current-password"></label>
    <button class="primary wide" id="go">Войти</button>
    <button class="link" id="forgot" style="margin-top:8px">Забыли пароль?</button>
    <p class="muted small">Аккаунты создаются в Supabase: Authentication → Users → Add user.</p></div>`;
  $("#forgot").onclick = async () => {
    const email = $("#e").value.trim();
    if (!email) return toast("Сначала впишите email");
    const { error } = await S.sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    toast(error ? "Не получилось: " + error.message : "Письмо со ссылкой отправлено");
  };
  $("#go").onclick = async () => {
    const { error } = await S.sb.auth.signInWithPassword({ email: $("#e").value.trim(), password: $("#p").value });
    if (error) return toast("Не получилось войти: " + error.message);
    boot();
  };
}

function renderNewPassword() {
  $("#tabs").hidden = true;
  app.innerHTML = `<div class="card"><h1>Новый пароль</h1>
    <label class="f">Пароль, не короче 6 символов<input id="np" type="password" autocomplete="new-password"></label>
    <button class="primary wide" id="go">Сохранить</button></div>`;
  $("#go").onclick = async () => {
    const { error } = await S.sb.auth.updateUser({ password: $("#np").value });
    if (error) return toast("Не получилось: " + error.message);
    S.recovery = false;
    history.replaceState(null, "", location.pathname);
    toast("Пароль сохранён");
    boot();
  };
}

async function loadBase() {
  const cached = localStorage.getItem("foods");
  if (cached) setFoods(JSON.parse(cached));
  const [foods, prof, w] = await Promise.all([
    fetchAll(() => S.sb.from("foods").select("*").order("name")),
    q(S.sb.from("profiles").select("*").eq("id", S.user.id).maybeSingle()),
    q(S.sb.from("measurements").select("day,weight").not("weight", "is", null).order("day", { ascending: false }).limit(1)),
  ]);
  setFoods(foods);
  localStorage.setItem("foods", JSON.stringify(foods));
  S.profile = prof;
  S.weight = w[0]?.weight ?? null;
  if (prof) S.targets = N.computeTargets(prof, S.weight);
}
function setFoods(foods) { S.foods = foods; S.index = N.buildIndex(foods); }

async function saveTargets() {
  S.targets = N.computeTargets(S.profile, S.weight);
  await q(S.sb.from("profiles").update({ targets: S.targets, updated_at: new Date().toISOString() }).eq("id", S.user.id));
}

// ---------- Навигация ----------
$$("#tabs button").forEach((b) => (b.onclick = () => go(b.dataset.tab)));
function go(tab) {
  S.tab = tab;
  location.hash = tab;
  $$("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
  window.scrollTo(0, 0);
  ({ today: renderToday, stats: renderStats, body: renderBody, base: renderBase }[tab] || renderToday)();
}

// ---------- Сегодня ----------
async function loadDay() {
  const [entries, acts] = await Promise.all([
    q(S.sb.from("entries").select("*").eq("day", S.day).order("created_at")),
    q(S.sb.from("activities").select("*").eq("day", S.day).order("created_at")),
  ]);
  S.entries = entries; S.acts = acts;
}
async function loadFreq() {
  if (S.hist) return;
  const since = N.addDays(N.isoDay(), -60);
  S.hist = await q(S.sb.from("entries").select("food_id,name,grams,meal").gte("day", since).limit(2000));
}
// «Часто едите» для приёма пищи: что ели именно в этот приём; продукт с отметками приёмов — только если отмечен этот
function freqFor(meal) {
  const m = new Map();
  for (const r of S.hist || []) {
    const food = S.foods.find((f) => f.id === r.food_id) || S.foods.find((f) => f.name === r.name);
    if (!food) continue;
    const o = m.get(food.id) || { food, here: 0, g: [], gAll: [] };
    o.gAll.push(Number(r.grams));
    if ((r.meal || "Перекус") === meal) { o.here++; o.g.push(Number(r.grams)); }
    m.set(food.id, o);
  }
  const tagged = (f) => Array.isArray(f.meals) && f.meals.length > 0;
  const med = (a) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
  return [...m.values()]
    // Отметки, поставленные вручную, главные. Отметки из истории (общие на двоих) дополняются
    // своей историей: что сам ешь в этот приём (2+ раза или в четверти случаев за 60 дней), появляется.
    .filter((o) => !tagged(o.food) ? o.here > 0
      : o.food.meals.includes(meal) || (!o.food.meals_manual && (o.here >= 2 || o.here / o.gAll.length >= 0.25)))
    .sort((a, b) => b.here - a.here || b.gAll.length - a.gAll.length)
    .slice(0, 14)
    .map((o) => ({ food: o.food, name: o.food.name, grams: Math.round(med(o.g.length ? o.g : o.gAll)) }));
}
function freqHTML() {
  S.freq = freqFor(S.meal);
  return S.freq.length ? `<h3>Часто едите</h3><div class="chips" id="freq">${S.freq.map((f, i) => `<button class="chip" data-i="${i}">${esc(f.name)} ${f.grams}</button>`).join("")}</div>` : "";
}
function bindFreq() {
  $$("#freq .chip").forEach((b) => (b.onclick = () => { const f = S.freq[b.dataset.i]; if (f) addFood(f.food, f.grams); }));
}

// «Б 31 · Ж 12 · У 40»
const bju = (n) => `Б ${r0(n.protein)} · Ж ${r0(n.fat)} · У ${r0(n.carbs)}`;

function dayLabel(iso) {
  const t = N.isoDay();
  if (iso === t) return "Сегодня";
  if (iso === N.addDays(t, -1)) return "Вчера";
  return new Date(iso + "T12:00:00").toLocaleDateString("ru-RU", { weekday: "short", day: "numeric", month: "long" });
}

function barsHTML(tot, targets, burned = 0) {
  const html = N.NUTRIENTS.map((n) => {
    const target = n.key === "kcal" ? targets.kcal + burned : targets[n.key];
    const st = N.barState(n, tot[n.key] || 0, target);
    const w = Math.min(st.pct, 1) * 100;
    const overW = st.pct > 1 ? Math.min((st.pct - 1) / st.pct, 0.5) * 100 : 0;
    const isOver = st.pct > 1 && n.type !== "min" && (n.type === "max" || st.pct > 1.1);
    const cls = st.status === "over" ? "st-over" : st.status === "good" ? "st-good" : st.status === "warn" ? "st-warn" : "";
    const pctTxt = `${Math.round(st.pct * 100)}%`;
    if (n.key !== "kcal") return `<div class="bar ${n.key}" data-k="${n.key}">
      <div class="top"><span>${n.label}</span><span class="num ${cls}">${pctTxt}</span></div>
      <div class="track" role="img" aria-label="${n.label}: ${pctTxt}">
        <div class="fill" style="width:${isOver ? 100 - overW : w}%;background:${n.color}"></div>
        ${isOver ? `<div class="over" style="width:${overW}%"></div>` : ""}
      </div>
      <div class="sub"><span class="num"><b>${st.eaten}</b>/${st.target} ${n.unit}</span><span class="${cls}">${st.note.replace("осталось", "ещё")}</span></div>
    </div>`;
    return `<div class="bar ${n.key}" data-k="${n.key}">
      <div class="top"><span>${n.label}</span><span class="num"><b>${st.eaten}</b> / ${st.target} ${n.unit}</span></div>
      <div class="track" role="img" aria-label="${n.label}: ${Math.round(st.pct * 100)}%">
        <div class="fill" style="width:${isOver ? 100 - overW : w}%;background:${n.color}"></div>
        ${isOver ? `<div class="over" style="width:${overW}%"></div>` : ""}
      </div>
      <div class="sub"><span class="num">${Math.round(st.pct * 100)}%${n.key === "kcal" && burned ? ` · активность +${r0(burned)}` : ""}</span><span class="${cls}">${st.note}</span></div>
    </div>`;
  });
  return html[0] + `<div class="mini">${html.slice(1).join("")}</div>`;
}

// Окно по тапу на шкалу: откуда набрали нутриент за день и короткие комментарии (по правилам, без ИИ)
function nutrientInfo(key, tot, burned) {
  const n = N.NUTRIENTS.find((x) => x.key === key);
  if (!n) return;
  const target = key === "kcal" ? S.targets.kcal + burned : S.targets[key];
  const st = N.barState(n, tot[key] || 0, target);
  const fmt = (v) => (Math.abs(v) >= 10 ? r0(v) : r1(v));
  const known = S.entries.filter((e) => e[key] != null), unknown = S.entries.length - known.length;
  const by = new Map();
  for (const e of known) {
    const o = by.get(e.name) || { name: e.name, v: 0, g: 0 };
    o.v += Number(e[key]) || 0; o.g += Number(e.grams) || 0; by.set(e.name, o);
  }
  const total = [...by.values()].reduce((a, o) => a + o.v, 0);
  const list = [...by.values()].filter((o) => o.v > 0).sort((a, b) => b.v - a.v);
  const rest = Math.max(target - (tot[key] || 0), 0), over = Math.max((tot[key] || 0) - target, 0);
  const notes = [];
  const lbl = n.label.toLowerCase();
  if (n.type === "min") notes.push(rest > 0 ? `До нормы ещё ${fmt(rest)} ${n.unit}.` : `Норма набрана${over ? `, сверху ${fmt(over)} ${n.unit}` : ""}. Хорошо.`);
  else if (n.type === "max") notes.push(over > 0 ? `Лимит превышен на ${fmt(over)} ${n.unit}. Один такой день не страшен, важнее среднее за неделю.`
    : st.pct > 0.85 ? `Лимит почти набран, остаётся ${fmt(rest)} ${n.unit}.` : `До лимита ещё ${fmt(rest)} ${n.unit}.`);
  else notes.push(st.pct > 1.1 ? `Выше нормы на ${fmt(over)} ${n.unit}.` : st.pct >= 0.9 ? "В пределах нормы." : `Осталось ${fmt(rest)} ${n.unit}.`);
  if (list.length >= 2 && total > 0 && list[0].v / total >= 0.4)
    notes.push(`Главный источник: «${list[0].name}», ${r0((list[0].v / total) * 100)}% от съеденного.`);
  // чем добрать или что убавить: из того, что человек сам ест
  const mine = [...new Set((S.hist || []).map((h) => h.food_id).filter(Boolean))].map((id) => S.foods.find((f) => f.id === id)).filter(Boolean);
  if (n.type === "min" && rest > 0) {
    const dens = (f) => (Number(f[key]) || 0) / Math.max(Number(f.kcal) || 1, 1);
    const pick = mine.filter((f) => Number(f[key]) > 0).sort((a, b) => dens(b) - dens(a)).slice(0, 3);
    if (pick.length) notes.push("Добрать из того, что вы обычно едите: " + pick.map((f) => {
      const g = Math.max(10, Math.min(Math.round(rest / Number(f[key]) * 10) * 10, Number(f.portion_g) || 150)); // не больше обычной порции
      return `${f.name} ${g} г ≈ +${fmt(Number(f[key]) * g / 100)} ${n.unit}`;
    }).join("; ") + ".");
  }
  if ((n.type === "max" && st.pct > 0.85) || (n.type === "range" && st.pct > 1.1)) {
    if (list[0]) notes.push(`Чтобы было меньше, проще всего уменьшить порцию «${list[0].name}» или заменить его.`);
    if (n.type === "max") {
      const low = mine.filter((f) => f[key] != null && Number(f[key]) <= (key === "chol" ? 5 : 1) && f.kind !== "recipe" && Number(f.protein) >= 10).slice(0, 3);
      if (low.length) notes.push(`Из ваших продуктов почти без ${key === "chol" ? "холестерина" : "насыщенных жиров"}: ${low.map((f) => f.name).join(", ")}.`);
    }
  }
  if (unknown) notes.push(`У ${unknown} ${unknown === 1 ? "записи" : "записей"} нет данных по показателю «${lbl}», в расчёт они не вошли.`);
  const rows = list.map((o) => `<div class="src"><span class="nm">${esc(o.name)} <span class="g">${r0(o.g)} г</span></span>
    <span class="num">${fmt(o.v)} ${n.unit}</span><span class="pct num muted">${total ? r0((o.v / total) * 100) : 0}%</span>
    <div class="sbar"><div style="width:${total ? (o.v / list[0].v) * 100 : 0}%;background:${n.color}"></div></div></div>`).join("");
  infoSheet(`<div class="row between"><h2 style="margin:0">${n.label}</h2><span class="num"><b>${st.eaten}</b> / ${st.target} ${n.unit}</span></div>
    <p class="small muted" style="margin:4px 0 12px">${dayLabel(S.day)}${key === "kcal" && burned ? `, с учётом активности +${r0(burned)}` : ""}</p>
    ${rows ? `<h3>Откуда</h3>${rows}` : `<p class="muted">За этот день ещё ничего не дало ${lbl === "калории" ? "калорий" : "этот показатель"}.</p>`}
    <h3>Комментарии</h3>${notes.map((t) => `<p class="note">${esc(t)}</p>`).join("")}`);
}
// Окно только для чтения: свой слой на весь экран. Тап где угодно (по окну или по фону) закрывает,
// прокрутка пальцем — нет. Нажатие достаётся самому слою, поэтому под окном ничего не срабатывает.
function infoSheet(html) {
  document.querySelector(".sheet")?.remove();
  const el = document.createElement("div");
  el.className = "sheet";
  el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true");
  el.innerHTML = `<div class="sheet-card">${html}</div>`;
  const y = window.scrollY;
  document.body.style.top = `-${y}px`;
  document.body.classList.add("locked"); document.documentElement.classList.add("locked");
  document.body.append(el);
  document.activeElement?.blur?.();
  let x0 = 0, y0 = 0, moved = false;
  el.addEventListener("pointerdown", (e) => { x0 = e.clientX; y0 = e.clientY; moved = false; });
  el.addEventListener("pointermove", (e) => { if (Math.hypot(e.clientX - x0, e.clientY - y0) > 10) moved = true; });
  el.addEventListener("touchmove", () => (moved = true), { passive: true });
  const close = () => {
    if (el.classList.contains("out")) return;
    el.classList.add("out");
    setTimeout(() => {
      el.remove();
      document.body.classList.remove("locked"); document.documentElement.classList.remove("locked");
      document.body.style.top = ""; window.scrollTo(0, y);
    }, still() ? 0 : 160);
  };
  el.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); if (!moved) close(); });
  document.addEventListener("keydown", function esc(e) { if (e.key === "Escape") { close(); document.removeEventListener("keydown", esc); } });
}
function softClose(dlg) {
  if (!dlg.open || dlg.classList.contains("closing")) return;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  dlg.classList.add("closing");
  setTimeout(() => { dlg.classList.remove("closing"); dlg.close(); }, still ? 0 : 160);
}

async function renderToday() {
  app.innerHTML = `<p class="muted center pad">Загрузка…</p>`;
  await Promise.all([loadDay(), loadFreq()]);
  const tot = N.sumRows(S.entries);
  const burned = S.acts.reduce((s, a) => s + Number(a.kcal || 0), 0);
  const rem = Object.fromEntries(N.NKEYS.map((k) => [k, (k === "kcal" ? S.targets.kcal + burned : S.targets[k]) - tot[k]]));
  const sugg = S.day === N.isoDay() && new Date().getHours() >= 11 ? N.suggestForRemaining(S.foods, rem) : [];
  const byMeal = N.MEALS.map((m) => ({ m, rows: S.entries.filter((e) => (e.meal || "Перекус") === m) })).filter((x) => x.rows.length);

  app.innerHTML = `
    <div class="dayhead">
      <button class="icon" id="prev" aria-label="Предыдущий день">${icon("left")}</button>
      <div class="center"><h1>${dayLabel(S.day)}</h1></div>
      <button class="icon" id="next" aria-label="Следующий день" ${S.day >= N.isoDay() ? "disabled style=opacity:.25" : ""}>${icon("right")}</button>
    </div>
    <div id="weekly"></div>
    <section class="card" id="tbars">${barsHTML(tot, S.targets, burned)}</section>
    <section class="card" id="add">
      <div class="row between" style="margin-bottom:8px"><h2 style="margin:0">Записать еду</h2><button type="button" class="cam" id="cam" aria-label="Добавить продукт по фото этикетки">${icon("camera")}</button></div>
      <div class="chips" id="meals">${N.MEALS.map((m) => `<button class="chip ${m === S.meal ? "on" : ""}" data-m="${m}">${m}</button>`).join("")}</div>
      <div id="rows">${rowsHTML()}</div>
      <div class="row addbtns"><button type="button" id="newfood">${icon("plus")}Новый продукт</button><button type="button" id="compose">${icon("layers")}Собрать блюдо</button></div>
      <div id="freqbox">${freqHTML()}</div>
      <button class="primary wide" id="save" disabled style="margin-top:12px">Записать</button>
    </section>
    ${sugg.length ? `<section class="card"><h2>Чем добрать норму</h2>${sugg.map((s) => `<div class="ent"><span class="nm">${esc(s.food.name)} <span class="g">${s.grams} г</span></span><span class="small muted">${r0(s.n.kcal)} ккал · Б ${r0(s.n.protein)} · Кл ${r1(s.n.fiber)}</span></div>`).join("")}</section>` : ""}
    <section class="card">
      <div class="row between"><h2 style="margin:0">Дневник</h2>${S.entries.length ? `<span class="num">${r0(tot.kcal)} ккал</span>` : ""}</div>
      ${S.entries.length ? `<div class="bju small muted" style="margin:4px 0 8px">${bju(tot)}</div>` : ""}
      ${byMeal.length ? byMeal.map(({ m, rows }) => { const t = N.sumRows(rows); return `<details class="meal" data-m="${m}" ${S.openMeals.has(m) ? "open" : ""}><summary><span class="mname">${m}<span class="bju small muted">${bju(t)}</span></span><span class="num">${r0(t.kcal)} ккал</span></summary>
        ${rows.map((e) => `<div class="ent" data-id="${e.id}"><span class="nm">${esc(e.name)} <span class="g">${r0(e.grams)} г</span><span class="bju small muted">${bju(e)}</span></span><span class="k">${r0(e.kcal)}</span><button class="icon" data-del="${e.id}" aria-label="Удалить ${esc(e.name)}">${icon("x")}</button></div>`).join("")}</details>`; }).join("")
      : `<p class="muted">Пока пусто. Напишите, что съели, в поле выше.</p>`}
      ${S.acts.length ? `<h3><span>Активность</span></h3>${S.acts.map((a) => `<div class="ent"><span class="nm">${esc(a.kind)} <span class="g">${r0(a.minutes)} мин</span></span><span class="k good">−${r0(a.kcal)}</span><button class="icon" data-adel="${a.id}" aria-label="Удалить">${icon("x")}</button></div>`).join("")}` : ""}
    </section>`;

  if (S.day === N.isoDay()) weeklyReview().catch(() => {});
  $$("#tbars .bar").forEach((el) => {
    el.setAttribute("role", "button"); el.tabIndex = 0;
    el.onclick = () => nutrientInfo(el.dataset.k, tot, burned);
  });
  $("#prev").onclick = () => { S.day = N.addDays(S.day, -1); renderToday(); };
  $("#next").onclick = () => { if (S.day < N.isoDay()) { S.day = N.addDays(S.day, 1); renderToday(); } };
  $$("#meals .chip").forEach((b) => (b.onclick = () => {
    S.meal = b.dataset.m; $$("#meals .chip").forEach((x) => x.classList.toggle("on", x === b));
    $("#freqbox").innerHTML = freqHTML(); bindFreq();
  }));
  bindFreq();
  $("#save").onclick = saveDraft;
  $("#newfood").onclick = () => editFood({}, { onSaved: (name) => addToDraft(name) });
  $("#compose").onclick = () => composeDish();
  $("#cam").onclick = () => photoToDraft();
  $$("details.meal").forEach((d) => { smoothDetails(d); d.ontoggle = () => (d.open ? S.openMeals.add(d.dataset.m) : S.openMeals.delete(d.dataset.m)); });
  $$("[data-del]").forEach((b) => (b.onclick = async (ev) => {
    ev.stopPropagation();
    const e = S.entries.find((x) => String(x.id) === b.dataset.del);
    if (!pastOk() || !confirm(`Удалить «${e?.name || "запись"}»${e ? ", " + r0(e.grams) + " г" : ""}?`)) return;
    await q(S.sb.from("entries").delete().eq("id", b.dataset.del)); renderToday();
  }));
  $$("[data-adel]").forEach((b) => (b.onclick = async () => {
    if (!pastOk() || !confirm("Удалить тренировку?")) return;
    await q(S.sb.from("activities").delete().eq("id", b.dataset.adel)); renderToday();
  }));
  $$(".ent[data-id]").forEach((el) => (el.onclick = () => editEntry(S.entries.find((e) => String(e.id) === el.dataset.id))));
  S.rows.forEach((r) => (r.flash = false));
  bindRows();
  updateSaveBtn();
}

// Правка прошедшего дня — только после подтверждения
function pastOk() {
  if (S.day >= N.isoDay()) return true;
  const d = new Date(S.day + "T12:00:00").toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
  return confirm(`Это прошедший день (${d}). Точно внести изменения?`);
}

// ---------- Ввод еды строками ----------
// Строка: то, что набрано («гречка 150»), найденный продукт, вес. Черновик хранится в телефоне.
let rowSeq = 0;
function newRow(text = "", extra = {}) { return { k: ++rowSeq, text, food: null, grams: null, gManual: false, picked: false, alts: [], name: "", ...extra }; }
function loadRows() {
  try {
    const saved = JSON.parse(localStorage.getItem("rows") || "null");
    if (Array.isArray(saved)) return saved.map((r) => newRow(r.text, { gManual: !!r.gManual, grams: r.grams ?? null, pickedId: r.foodId ?? null }));
  } catch {}
  const old = localStorage.getItem("draft"); // черновик из прошлой версии
  localStorage.removeItem("draft");
  return old ? N.parseText(S.index, old).map((p) => newRow(p.raw)) : [];
}
function saveRows() {
  localStorage.setItem("rows", JSON.stringify(S.rows.filter((r) => r.text.trim() || r.food).map((r) => ({ text: r.text, grams: r.gManual ? r.grams : null, gManual: r.gManual, foodId: r.picked ? r.food?.id : null }))));
}
function parseRow(r) {
  const p = N.parseText(S.index, r.text)[0] || { name: "", alts: [], food: null, grams: null };
  r.name = p.name || ""; r.alts = p.alts || [];
  if (r.pickedId != null) { r.food = S.foods.find((f) => f.id === r.pickedId) || null; r.picked = !!r.food; delete r.pickedId; }
  // Само подставляется только точное название или синоним, остальное ждёт выбора из списка.
  if (!r.picked) { r.cand = p.food; r.food = p.food && isExact(p.food, r.name) ? p.food : null; }
  if (!r.gManual) r.grams = r.food ? (r.picked || r.food !== p.food ? Math.round(N.gramsFor(r.food, p.qty, p.unit)) : p.grams)
    : p.qty && (!p.unit || p.unit === "g") ? p.qty : null; // вес виден и до выбора продукта
}
// «гречка 150, 2 яйца» в одной строке → несколько строк
function splitRow(r) {
  const i = S.rows.indexOf(r);
  if (i < 0 || r.picked) return false; // выбранный из базы продукт не делим, даже если в названии есть «и»
  const parts = N.parseText(S.index, r.text);
  if (parts.length < 2) return false;
  S.rows.splice(i, 1, ...parts.map((p) => { const n = newRow(p.raw); parseRow(n); return n; }));
  return true;
}
// Ушли из строки: вместо «гречка 150» показать название из базы, вес остаётся в своей колонке
function tidyRow(r) {
  if (!r.food || !r.text.trim() || r.text === r.food.name) return false;
  r.text = r.food.name; r.name = r.food.name; r.picked = true; r.gManual = r.grams != null;
  return true;
}
// Точное совпадение: те же слова, с точностью до окончаний («борща» = «борщ», «яйца» = «яйцо»).
function isExact(f, name) {
  const ws = (t) => N.norm(t || "").split(/\s+/).filter(Boolean);
  const same = (a, b) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return a === b || (i >= 3 && i >= Math.max(a.length, b.length) - 3); };
  const q = ws(name);
  return !!q.length && [f.name, ...(f.aliases || [])].some((v) => { const w = ws(v); return w.length === q.length && w.every((x, i) => same(x, q[i])); });
}
function exactRow(r) {
  const n = N.norm(r.name || "");
  if (!n || !r.food) return false;
  return [r.food.name, ...(r.food.aliases || [])].some((a) => N.norm(a) === n);
}
const rowKcal = (r) => (r.food && r.grams > 0 ? N.nutrientsFor(r.food, r.grams).kcal : 0);

// Одна пустая строка всегда последняя; новая появляется, когда в последней выбран продукт.
function normRows() {
  const last = S.rows.at(-1);
  S.rows = S.rows.filter((r) => r.text.trim() || r === last || r.k === S.activeRow);
  const tail = S.rows.at(-1);
  if (!tail || (tail.text.trim() && tail.food)) S.rows.push(newRow());
}
function rowHTML(r) {
  const empty = r === S.rows.at(-1) && !r.text.trim();
  return `<div class="frow${r.flash ? " flash" : ""}${empty ? " empty" : ""}" data-k="${r.k}">
      <input class="ft" value="${esc(r.text)}" placeholder="${empty && S.rows.length > 1 ? "ещё продукт" : "например, гречка 150"}" autocomplete="off" autocapitalize="off" enterkeyhint="next" aria-label="Продукт">
      <input class="fg" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="next" value="${r.grams ?? ""}" placeholder="г" aria-label="Граммы">
      <span class="fk num right">${r.food ? r0(rowKcal(r)) : ""}</span>
      <button type="button" class="icon fx" aria-label="Убрать строку">${icon("x")}</button>
      <div class="fm">${matchHTML(r)}</div></div>`;
}
function rowsHTML() {
  normRows();
  return `<div class="frow frh"><span>Продукт</span><span class="right">Вес, г</span><span class="right">ккал</span><span></span></div>` + S.rows.map(rowHTML).join("");
}
// дописать пустую строку, не перерисовывая остальные (фокус и клавиатура остаются)
function ensureTail() {
  const tail = S.rows.at(-1);
  if (tail && !(tail.text.trim() && tail.food)) return;
  const r = newRow(); S.rows.push(r);
  $("#rows")?.insertAdjacentHTML("beforeend", rowHTML(r));
  $$("#rows .frow.empty").forEach((el) => el.dataset.k !== String(r.k) && el.classList.remove("empty"));
  bindRows();
}
function matchHTML(r) {
  if (!r.text.trim()) return "";
  const title = cap(r.name || r.text.trim());
  const create = `<button type="button" class="mk dd-opt dd-new" data-new="${r.k}">＋ Создать «${esc(title)}»</button>`;
  if (!(S.activeRow === r.k && S.ftFocus)) {
    if (r.food) return "";
    return r.cand ? `<span class="small bad">Выберите продукт из списка</span>` : `<span class="small bad">Нет в базе.</span> ${create.replace("mk dd-opt dd-new", "chip mk")}`;
  }
  const seen = new Set(), opts = [];
  for (const f of [r.food, r.cand, ...(r.alts || [])]) if (f && !seen.has(f.id)) { seen.add(f.id); opts.push(f); }
  const exact = r.food && exactRow(r);
  const list = opts.slice(0, 5).map((f) => `<button type="button" class="mk dd-opt${r.food?.id === f.id ? " sel" : ""}" data-pick="${f.id}">
      <span class="dd-name">${esc(f.name)}</span><span class="dd-meta">${f.kind === "recipe" ? "рецепт · " : ""}${r0(f.kcal)} ккал/100 г</span></button>`).join("");
  return `<div class="dd" role="listbox">${list}${exact ? "" : create}</div>`;
}
function drawRows() {
  const box = $("#rows");
  if (!box) return;
  box.innerHTML = rowsHTML();
  S.rows.forEach((r) => (r.flash = false));
  bindRows();
  updateSaveBtn();
}
function refreshRow(r) {
  const el = $(`.frow[data-k="${r.k}"]`);
  if (!el) return;
  const fg = $(".fg", el);
  if (document.activeElement !== fg) fg.value = r.grams ?? "";
  $(".fk", el).textContent = r.food ? r0(rowKcal(r)) : "";
  el.classList.toggle("empty", r === S.rows.at(-1) && !r.text.trim());
  const fm = $(".fm", el), had = !!$(".dd", fm);
  fm.innerHTML = matchHTML(r);
  if (!had && $(".dd", fm) && !still()) $(".dd", fm).classList.add("dd-in");
  bindMatch(el, r);
  updateSaveBtn();
}
function bindMatch(el, r) {
  $$(".mk", el).forEach((b) => {
    b.onpointerdown = (ev) => ev.preventDefault(); // не терять фокус поля
    b.onclick = () => {
      if (b.dataset.new) return editFood({ name: cap(r.name || r.text.trim()) }, { onSaved: (name) => { r.text = name + (r.gManual || !r.grams ? "" : " " + r.grams); r.picked = false; parseRow(r); saveRows(); drawRows(); } });
      r.food = S.foods.find((f) => String(f.id) === b.dataset.pick); r.picked = true;
      if (!r.gManual) { const p = N.parseText(S.index, r.text)[0]; r.grams = Math.round(N.gramsFor(r.food, p?.qty, p?.unit)); }
      saveRows(); refreshRow(r); ensureTail();
      $(".fg", el)?.focus(); // дальше вес
    };
  });
}
function bindRows() {
  $$("#rows .frow[data-k]").forEach((el) => {
    const r = S.rows.find((x) => String(x.k) === el.dataset.k);
    const ft = $(".ft", el), fg = $(".fg", el);
    const focus = (isFt) => () => {
      const prev = S.activeRow !== r.k ? S.rows.find((x) => x.k === S.activeRow) : null;
      const changed = S.activeRow !== r.k || S.ftFocus !== isFt;
      S.activeRow = r.k; S.ftFocus = isFt;
      if (prev) refreshRow(prev);
      if (changed) refreshRow(r);
    };
    ft.onfocus = focus(true); fg.onfocus = focus(false);
    ft.oninput = () => { r.text = ft.value; r.picked = false; parseRow(r); saveRows(); refreshRow(r); };
    ft.onkeydown = (ev) => {
      if (ev.key !== "Enter") return;
      ev.preventDefault();
      if (splitRow(r)) { S.rows.forEach(tidyRow); saveRows(); drawRows(); return; }
      tidyRow(r); saveRows();
      addRow();
    };
    ft.onblur = () => {
      if (splitRow(r)) { S.rows.forEach(tidyRow); saveRows(); drawRows(); return; }
      if (tidyRow(r)) { ft.value = r.text; saveRows(); }
      if (r.food) ensureTail();
      // список прячем после того, как сработает нажатие, иначе кнопки ниже «уезжают» из-под пальца
      setTimeout(() => { if (S.activeRow === r.k && document.activeElement !== ft) { S.ftFocus = false; refreshRow(r); } }, 250);
    };
    fg.onkeydown = (ev) => {
      if (ev.key !== "Enter") return;
      ev.preventDefault();
      ensureTail();
      const i = S.rows.indexOf(r), next = S.rows[i + 1];
      if (next) $(`.frow[data-k="${next.k}"] .ft`)?.focus();
    };
    fg.oninput = () => { r.grams = Number(fg.value) || 0; r.gManual = fg.value !== ""; if (!r.gManual) parseRow(r); saveRows(); refreshRow(r); };
    $(".fx", el).onclick = () => { S.rows = S.rows.filter((x) => x !== r); saveRows(); drawRows(); };
    bindMatch(el, r);
  });
}
function addRow(text = "") {
  const empty = S.rows.find((r) => !r.text.trim());
  const r = empty || newRow(text);
  if (!empty) S.rows.push(r);
  drawRows();
  const ft = $(`.frow[data-k="${r.k}"] .ft`);
  if (ft) ft.focus();
}
// Добавить продукт строкой (после «Часто едите», фото, нового продукта): тот же продукт — прибавить вес
function addFood(food, grams) {
  const same = S.rows.find((r) => r.food && r.food.id === food.id);
  if (same) { same.grams = Math.round((same.grams || 0) + grams); same.text = food.name; same.gManual = true; same.picked = true; same.flash = true; }
  else {
    const empty = S.rows.find((r) => !r.text.trim());
    const r = empty || newRow();
    Object.assign(r, { text: food.name, name: food.name, food, grams, picked: true, gManual: true, flash: true });
    if (!empty) S.rows.push(r);
  }
  saveRows(); drawRows();
}
function addToDraft(name) {
  const food = S.foods.find((f) => f.name === name);
  if (food) addFood(food, Math.round(N.gramsFor(food, null)));
  else { S.rows.push(newRow(name, { flash: true })); parseRow(S.rows.at(-1)); saveRows(); drawRows(); }
}
function updateSaveBtn() {
  const ok = S.rows.filter((r) => r.food && r.grams > 0);
  const btn = $("#save");
  if (!btn) return;
  btn.disabled = !ok.length;
  btn.textContent = ok.length ? `Записать · ${r0(ok.reduce((s, r) => s + rowKcal(r), 0))} ккал` : "Записать";
}
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

async function saveDraft() {
  S.rows.forEach((r) => splitRow(r));
  const ok = S.rows.filter((r) => r.food && r.grams > 0);
  const wait = S.rows.filter((r) => r.text.trim() && !ok.includes(r));
  if (!ok.length) { if (wait.length) toast(wait[0].food ? `Укажите вес: ${wait[0].food.name}` : `Выберите продукт из списка: ${wait[0].text}`); return; }
  if (!pastOk()) return;
  const rows = ok.map((r) => ({ day: S.day, meal: S.meal, food_id: r.food.id, name: r.food.name, grams: r.grams, ...N.nutrientsFor(r.food, r.grams) }));
  $("#save").disabled = true;
  try { await q(S.sb.from("entries").insert(rows)); }
  catch { $("#save").disabled = false; return; } // строки остаются, можно нажать ещё раз
  S.rows = S.rows.filter((r) => !ok.includes(r) && r.text.trim());
  saveRows();
  S.hist = null;
  toast(`Записано: ${rows.length}`);
  renderToday();
}

function modal(html, onSubmit, init) {
  const dlg = $("#modal"), form = $("#modalForm");
  form.innerHTML = html;
  form.onsubmit = async (ev) => {
    const btn = ev.submitter?.value;
    if (btn === "cancel") return;
    ev.preventDefault();
    const r = await onSubmit(btn, form);
    if (r !== false) dlg.close();
  };
  init?.(form);
  // iPhone прокручивает страницу под окном: фиксируем её, пока окно открыто
  if (!document.body.classList.contains("locked")) {
    const y = window.scrollY;
    document.body.style.top = `-${y}px`;
    document.body.classList.add("locked"); document.documentElement.classList.add("locked");
    dlg.addEventListener("close", () => {
      document.body.classList.remove("locked"); document.documentElement.classList.remove("locked");
      document.body.style.top = "";
      window.scrollTo(0, y);
    }, { once: true });
  }
  if (!dlg.open) {
    dlg.showModal();
    dlg.addEventListener("close", () => document.activeElement?.blur?.(), { once: true });
  }
  dlg.scrollTop = 0;
}

function editEntry(e) {
  modal(`<h2>${esc(e.name)}</h2>
    <label class="f">Граммы<input name="g" type="text" inputmode="decimal" autocomplete="off" value="${r0(e.grams)}"></label>
    <label class="f">Приём пищи<select name="m">${N.MEALS.map((m) => `<option ${m === e.meal ? "selected" : ""}>${m}</option>`).join("")}</select></label>
    <div class="row"><button value="cancel" formnovalidate>Отмена</button><span class="grow"></span><button class="primary" value="ok">Сохранить</button></div>`,
  async (btn, f) => {
    if (!pastOk()) return false;
    const g = Number(f.g.value) || 0;
    const k = g / Number(e.grams || 1);
    const upd = { grams: g, meal: f.m.value };
    // от цифр самой записи: правка или удаление рецепта в базе прошлые записи не меняет
    if (Number(e.grams) > 0) for (const key of N.NKEYS) upd[key] = Math.round(Number(e[key]) * k * 100) / 100;
    else { const food = S.foods.find((x) => x.id === e.food_id); if (food) Object.assign(upd, N.nutrientsFor(food, g)); } // у записи с 0 г своих цифр на грамм нет
    await q(S.sb.from("entries").update(upd).eq("id", e.id));
    renderToday();
  });
}

// ---------- Собрать блюдо ----------
function composeDish(opts = {}) {
  const rec = opts.recipe || null; // режим рецепта: правим или создаём блюдо в базе, в дневник не пишем
  const st = { type: rec ? (rec.dish_type || "other") : localStorage.getItem("dishType") || "salad", items: [], mode: "each", showAll: false, nameTouched: !!rec?.name };
  if (rec) for (const i of rec.ingredients || []) {
    const food = S.foods.find((f) => f.id === i.food_id) || S.foods.find((f) => f.name === i.name);
    if (food) st.items.push({ food, grams: Number(i.grams) || null });
  }
  const lost = rec ? (rec.ingredients || []).filter((i) => !S.foods.some((f) => f.id === i.food_id || f.name === i.name)).map((i) => i.name) : [];
  const local = JSON.parse(localStorage.getItem("dishUsage") || "{}");
  const usage = N.dishUsage(S.foods, local);
  const typeLabel = () => N.DISH_TYPES.find((d) => d.key === st.type)?.label || "Блюдо";
  let calc;
  modal(`<h2>${rec ? (rec.id ? "Рецепт" : "Новый рецепт") : "Собрать блюдо"}</h2>
    <label class="f">Название<input name="name" required value="${esc(rec?.name || "")}" placeholder="${rec ? "например, плов домашний" : ""}"></label>
    <div class="chips wrap" id="ctype" style="flex-wrap:wrap">${N.DISH_TYPES.map((d) => `<button type="button" class="chip" data-t="${d.key}">${d.label}</button>`).join("")}</div>
    ${lost.length ? `<p class="small bad">Нет в базе, уберите или добавьте заново: ${lost.map(esc).join(", ")}</p>` : ""}
    <h3 style="margin:12px 0 0">Ингредиенты${rec ? ", вес сырых продуктов" : ""}</h3>
    <div id="citems"></div>
    <input name="find" placeholder="Найти продукт или написать «огурец 150»" autocomplete="off" style="margin:4px 0 6px">
    <div class="chips wrap" id="cfound" style="flex-wrap:wrap"></div>
    <button type="button" id="ctoggle" style="all:unset;display:flex;width:100%;justify-content:space-between;align-items:center;cursor:pointer;margin-top:6px" aria-expanded="false">
      <h3 style="margin:0">Добавить</h3><span id="ccaret" class="muted" style="font-size:18px;padding:4px 8px"></span></button>
    <div class="chips wrap" id="csug" style="flex-wrap:wrap"></div>
    <div class="seg" id="cmode" style="margin-top:12px"><button type="button" data-m="each" class="on">Вес каждого</button><button type="button" data-m="total">Общая масса</button></div>
    <label class="f" id="totalWrap" hidden>Общая масса блюда, г<input name="total" type="text" inputmode="decimal" autocomplete="off" placeholder="например 600"></label>
    <p class="small muted" id="cmodeHint"></p>
    ${rec ? `<div class="grid2"><label class="f">Вес готового блюда, г<input name="cooked" type="text" inputmode="decimal" autocomplete="off" value="${rec.cooked_g ?? ""}" placeholder="если взвешивали"></label>
      <label class="f">Обычная порция, г<input name="portion" type="text" inputmode="decimal" autocomplete="off" value="${rec.portion_g ?? 300}"></label></div>
      <label class="f">Другие названия через запятую<input name="aliases" value="${esc((rec.aliases || []).join(", "))}"></label>
      <div class="f"><span>Подходит для</span><div class="chips" style="flex-wrap:wrap;margin-top:4px">${N.MEALS.map((m) => `<label class="chip chk"><input type="checkbox" name="meal_${m}" ${(rec.meals || []).includes(m) ? "checked" : ""}>${m}</label>`).join("")}</div>
      <span class="small muted">По отметкам «Часто едите» показывает продукт только в эти приёмы. Без отметок — там, где вы его ели.</span></div>` : ""}
    <div id="csum" class="small"></div>
    ${rec ? "" : `<label class="f">Я съел, г<input name="eat" type="text" inputmode="decimal" autocomplete="off" placeholder="всё блюдо"></label>
    <label class="row small" style="margin:0 0 12px"><input type="checkbox" name="keep" style="width:auto"> Сохранить в базу, чтобы потом писать просто по названию</label>`}
    <div class="row">${rec?.id ? `<button value="del" formnovalidate class="bad">Удалить</button>` : ""}<button value="cancel" formnovalidate>Отмена</button><span class="grow"></span><button class="primary" value="ok">${rec ? "Сохранить" : "Записать"}</button></div>`,
  async (btn, form) => {
    if (rec && btn === "del") { if (!confirm(`Удалить рецепт «${rec.name}» из общей базы? Записи в дневниках останутся.`)) return false; await q(S.sb.from("foods").delete().eq("id", rec.id)); return refreshFoods(); }
    const r = calc(form);
    if (!r.items.length) { toast("Добавьте ингредиенты"); return false; }
    if (rec) {
      const name = form.name.value.trim();
      const same = S.foods.find((f) => f.id !== rec.id && f.name.toLowerCase() === name.toLowerCase());
      if (same) { toast(`«${same.name}» уже есть в базе — выберите другое название`); form.name.focus(); return false; }
      const row = { name, kind: "recipe", category: "dish", dish_type: st.type, aliases: form.aliases.value.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean),
        ingredients: r.items.map((i) => ({ food_id: i.food.id, name: i.food.name, grams: i.grams })), cooked_g: r.cooked, portion_g: Number(form.portion.value) || null, ...mealsRow(form, rec), ...r.per100 };
      if (rec.id) await foodsWrite(row, (x) => S.sb.from("foods").update(x).eq("id", rec.id));
      else await foodsWrite(row, (x) => S.sb.from("foods").insert(x));
      await refreshFoods();
      opts.onSaved?.(name);
      return;
    }
    if (!pastOk()) return false;
    const eat = Number(form.eat.value) || r.total;
    const name = form.name.value.trim() || typeLabel();
    let foodId = null;
    if (form.keep.checked) {
      const same = S.foods.find((f) => f.name.toLowerCase() === name.toLowerCase());
      if (same && !confirm(`«${same.name}» уже есть в базе${same.kind === "recipe" ? "" : " как продукт"}. Заменить его новым составом?\n\nОтмена — вернуться и поменять название.`)) { form.name.focus(); return false; }
      const row = { name: same ? same.name : name, kind: "recipe", category: "dish", dish_type: st.type, aliases: [], ingredients: r.items.map((i) => ({ food_id: i.food.id, name: i.food.name, grams: i.grams })),
        cooked_g: r.total, portion_g: eat, ...r.per100 };
      const saved = await foodsWrite(row, (r) => S.sb.from("foods").upsert(r, { onConflict: "name" }).select("id").single());
      foodId = saved.id;
    }
    const n = {};
    for (const k of N.NKEYS) n[k] = Math.round(r.per100[k] * eat) / 100;
    await q(S.sb.from("entries").insert({ day: S.day, meal: S.meal, food_id: foodId, name, grams: eat, ...n }));
    // запомнить, что кладёте в этот тип блюда
    const u = (local[st.type] ||= {});
    for (const i of r.items) u[i.food.id] = (u[i.food.id] || 0) + 1;
    localStorage.setItem("dishUsage", JSON.stringify(local));
    localStorage.setItem("dishType", st.type);
    if (foodId) refreshFoods().catch(() => {});
    toast(`Записано: ${name}, ${r0(eat)} г`);
    S.hist = null;
    renderToday();
  },
  (form) => {
    const setType = (t) => {
      st.type = t; st.showAll = false;
      $$("#ctype .chip").forEach((b) => b.classList.toggle("on", b.dataset.t === t));
      if (!st.nameTouched) form.name.value = typeLabel();
      draw();
    };
    const add = (food, grams = null) => {
      if (!food || st.items.some((i) => i.food.id === food.id)) return;
      st.items.push({ food, grams });
      draw();
    };
    // Подсказки: первые 3 ряда — по частоте, остальное под катом, по алфавиту.
    const chip = (f) => `<button type="button" class="chip" data-id="${f.id}">${esc(f.name)}</button>`;
    const drawSug = (sug) => {
      const box = $("#csug");
      if (!box.offsetParent) { requestAnimationFrame(() => drawSug(sug)); return; } // окно ещё не показано
      const rows = () => new Set([...box.children].map((c) => c.offsetTop)).size;
      // сколько подсказок влезает в 3 ряда вместе с кнопкой «ещё»
      let k = sug.length;
      box.innerHTML = sug.map(chip).join("");
      if (rows() > 3) {
        k = 0;
        for (let n = 1; n <= sug.length; n++) {
          box.innerHTML = sug.slice(0, n).map(chip).join("") + `<button type="button" class="chip">ещё 000…</button>`;
          if (rows() > 3) break;
          k = n;
        }
      }
      const rest = sug.slice(k).sort((x, y) => x.name.localeCompare(y.name, "ru"));
      const open = st.showAll && rest.length > 0;
      box.innerHTML = sug.slice(0, k).map(chip).join("") +
        (open ? `<div style="flex-basis:100%;height:0;border-top:1px solid var(--line);margin:4px 0"></div>` + rest.map(chip).join("") : "") +
        (rest.length ? `<button type="button" class="chip" id="cmore">${open ? "свернуть" : `ещё ${rest.length}…`}</button>` : "");
      $$("#csug [data-id]").forEach((el) => (el.onclick = () => add(S.foods.find((f) => String(f.id) === el.dataset.id))));
      const toggle = () => { st.showAll = !st.showAll; animateHeight(box, () => drawSug(sug)); };
      if ($("#cmore")) $("#cmore").onclick = toggle;
      $("#ctoggle").onclick = rest.length ? toggle : null;
      $("#ctoggle").setAttribute("aria-expanded", open ? "true" : "false");
      $("#ccaret").innerHTML = rest.length ? icon(open ? "up" : "down") : "";
    };
    const draw = () => {
      $("#citems").innerHTML = st.items.length ? st.items.map((it, k) => `<div class="pv"><div class="nm">${esc(it.food.name)}</div>
        <input type="text" inputmode="decimal" autocomplete="off" data-k="${k}" value="${it.grams ?? ""}" placeholder="${st.mode === "total" ? "поровну" : r0(N.gramsFor(it.food, null)) + " г"}" aria-label="Граммы">
        <button type="button" class="icon" data-rm="${k}" aria-label="Убрать ${esc(it.food.name)}">${icon("x")}</button></div>`).join("")
        : `<p class="small muted">Нажимайте на продукты ниже, чтобы добавить их в блюдо.</p>`;
      $$("#citems input").forEach((inp) => (inp.oninput = () => { st.items[inp.dataset.k].grams = inp.value === "" ? null : Number(inp.value); summary(); }));
      $$("#citems [data-rm]").forEach((b) => (b.onclick = () => { st.items.splice(Number(b.dataset.rm), 1); draw(); }));
      const ex = new Set(st.items.map((i) => i.food.id));
      const sug = N.suggestIngredients(S.foods.filter((f) => f.id !== rec?.id), st.type, usage[st.type] || {}, ex, !!rec); // в рецепт кладут и сырое
      drawSug(sug);
      $("#cmodeHint").textContent = st.mode === "total" ? "Вписанный вес — точное количество (например, масло 10 г). Остальное делят поровну ингредиенты без веса. Если вес вписан у всех — пересчёт пропорционально." : "Без веса берётся обычная порция продукта.";
      summary();
    };
    const summary = () => {
      const r = calc(form);
      $("#csum").innerHTML = r.items.length ? `<p class="muted">${st.mode === "total" ? r.items.map((i) => `${esc(i.food.name)} ${i.grams} г`).join(" · ") + "<br>" : ""}${rec ? `Сырой вес ${r0(r.total)} г, готовый ${r0(r.cooked)} г` : `Всего ${r0(r.total)} г`} · на 100 г${rec ? " готового" : ""}: <b>${r0(r.per100.kcal)} ккал</b>, Б ${r.per100.protein}, Ж ${r.per100.fat}, У ${r.per100.carbs}, Кл ${r.per100.fiber}</p>` : "";
    };
    calc = (f) => {
      const list = st.items.map((i) => ({ food: i.food, grams: i.grams ?? N.gramsFor(i.food, null), explicit: i.grams != null }));
      const items = N.composeDish(list, st.mode === "total" ? f.total.value : 0);
      const cooked = rec ? Number(f.cooked.value) || 0 : 0;
      const { per100, rawWeight } = N.recipePer100(items, cooked);
      return { items, per100, total: rawWeight, cooked: cooked || rawWeight };
    };
    form.name.oninput = () => (st.nameTouched = true);
    $$("#ctype .chip").forEach((b) => (b.onclick = () => setType(b.dataset.t)));
    $$("#cmode button").forEach((b) => (b.onclick = () => {
      st.mode = b.dataset.m;
      $$("#cmode button").forEach((x) => x.classList.toggle("on", x === b));
      $("#totalWrap").hidden = st.mode !== "total";
      draw();
    }));
    form.total.oninput = summary;
    if (rec) form.cooked.oninput = summary;
    // поиск: показываем найденное; Enter добавляет «огурец 150» с весом
    form.find.oninput = () => {
      const v = form.find.value.trim();
      const hits = v ? N.searchFoods(S.index, N.parseItem(v).name || v, 8).map((h) => h.food).filter((f) => f.kind !== "recipe") : [];
      $("#cfound").innerHTML = hits.map((f) => `<button type="button" class="chip" data-id="${f.id}">+ ${esc(f.name)}</button>`).join("");
      $$("#cfound [data-id]").forEach((b) => (b.onclick = () => { const p = N.parseText(S.index, v)[0]; add(S.foods.find((f) => String(f.id) === b.dataset.id), p?.qty != null ? p.grams : null); form.find.value = ""; $("#cfound").innerHTML = ""; }));
    };
    form.find.onkeydown = (ev) => {
      if (ev.key !== "Enter") return;
      ev.preventDefault();
      for (const p of N.parseText(S.index, form.find.value)) if (p.food) add(p.food, p.qty != null ? p.grams : null);
      form.find.value = ""; $("#cfound").innerHTML = "";
    };
    setType(st.type);
  });
}

// ---------- Карточка продукта/рецепта ----------
// Пороги — из правил ЕС о заявлениях о пищевой ценности (Регламент 1924/2006, на 100 г),
// для «много жиров/насыщенных» — светофор маркировки Великобритании (FSA), для калорийности — WCRF (> 275 ккал/100 г).
function foodClaims(f) {
  const has = (k) => f[k] != null && f[k] !== "";
  const v = (k) => Number(f[k]);
  const pros = [], cons = [];
  if (has("kcal") && has("protein") && v("kcal") > 0) {
    const share = (v("protein") * 4) / v("kcal");
    if (share >= 0.2) pros.push(["Много белка", `${r0(share * 100)}% калорий из белка (ЕС: от 20%)`]);
    else if (share >= 0.12) pros.push(["Источник белка", `${r0(share * 100)}% калорий из белка (ЕС: от 12%)`]);
  }
  if (has("fiber")) {
    if (v("fiber") >= 6) pros.push(["Много клетчатки", `${r1(v("fiber"))} г на 100 г (ЕС: от 6 г)`]);
    else if (v("fiber") >= 3) pros.push(["Источник клетчатки", `${r1(v("fiber"))} г на 100 г (ЕС: от 3 г)`]);
  }
  if (has("fat") && v("fat") <= 3) pros.push(["Мало жиров", `${r1(v("fat"))} г на 100 г (ЕС: до 3 г)`]);
  if (has("satfat") && has("kcal") && v("satfat") <= 1.5 && v("satfat") * 9 <= v("kcal") * 0.1 && !(has("fat") && v("fat") <= 0.5)) pros.push(["Мало насыщенных жиров", `${r1(v("satfat"))} г на 100 г (ЕС: до 1,5 г)`]);
  if (has("kcal") && v("kcal") <= 40) pros.push(["Низкая калорийность", `${r0(v("kcal"))} ккал на 100 г (ЕС: до 40)`]);
  if (has("kcal") && v("kcal") > 275) cons.push(["Высокая калорийность", `${r0(v("kcal"))} ккал на 100 г (WCRF: выше 275)`]);
  if (has("fat") && v("fat") > 17.5) cons.push(["Много жиров", `${r1(v("fat"))} г на 100 г (FSA: выше 17,5 г)`]);
  if (has("satfat") && v("satfat") > 5) cons.push(["Много насыщенных жиров", `${r1(v("satfat"))} г на 100 г (FSA: выше 5 г)`]);
  if (has("chol") && v("chol") >= 100) {
    const portion = Number(f.portion_g) || 100;
    cons.push(["Много холестерина", `${r0(v("chol"))} мг на 100 г, в порции ${r0(v("chol") * portion / 100)} мг из 300 в день`]);
  }
  return { pros, cons };
}

function showCard(f) {
  if (!f) return;
  const isRec = f.kind === "recipe";
  const kcal = Number(f.kcal) || 0;
  const macro = [["protein", "Белки", 4, "var(--p)"], ["fat", "Жиры", 9, "var(--f)"], ["carbs", "Углеводы", 4, "var(--c)"]];
  const energy = macro.reduce((s, [k, , m]) => s + (Number(f[k]) || 0) * m, 0) || 1;
  const portion = Number(f.portion_g) || null;
  const { pros, cons } = foodClaims(f);
  const cat = isRec ? (N.DISH_TYPES.find((d) => d.key === f.dish_type)?.label || "Блюдо") : (N.CATEGORIES.find(([k]) => k === f.category)?.[1] || "");
  const val = (k, unit, d = 1) => (f[k] == null || f[k] === "" ? "—" : `${d ? r1(f[k]) : r0(f[k])} ${unit}`);
  modal(`<div class="row between" style="align-items:flex-start"><div><h2 style="margin:0">${esc(f.name)}</h2>
      <div class="small muted">${isRec ? "Рецепт" : "Продукт"}${cat ? " · " + esc(cat) : ""}${(f.meals || []).length ? " · " + f.meals.join(", ").toLowerCase() : ""}</div></div>
      <button type="button" id="cedit">Изменить</button></div>
    <div class="card-kcal"><div><span class="big">${r0(kcal)}</span> ккал <span class="muted">на 100 г</span></div>
      ${portion ? `<div class="muted">порция ${r0(portion)} г — <b>${r0(kcal * portion / 100)} ккал</b></div>` : ""}</div>
    <div class="msplit" role="img" aria-label="Доли калорий: ${macro.map(([k, l, m]) => `${l} ${r0(((Number(f[k]) || 0) * m / energy) * 100)}%`).join(", ")}">
      ${macro.map(([k, , m, c]) => `<span style="flex:${((Number(f[k]) || 0) * m / energy).toFixed(3)};background:${c}"></span>`).join("")}</div>
    <div class="mgrid">${macro.map(([k, l, m, c]) => `<div><i style="background:${c}"></i><b>${val(k, "г")}</b><span class="small">${l}</span><span class="small muted">${r0(((Number(f[k]) || 0) * m / energy) * 100)}% калорий</span>${portion && portion !== 100 && f[k] != null ? `<span class="small muted">порция: ${r1(Number(f[k]) * portion / 100)} г</span>` : ""}</div>`).join("")}</div>
    <div class="mini2">
      <div><span class="muted small">Клетчатка</span><b>${val("fiber", "г")}</b></div>
      <div><span class="muted small">Насыщ. жиры</span><b>${val("satfat", "г")}</b></div>
      <div><span class="muted small">Холестерин</span><b>${val("chol", "мг", 0)}</b></div></div>
    ${pros.length || cons.length ? `<div class="claims">${pros.map(([t, d]) => `<div class="claim good"><b>＋ ${t}</b><span class="small">${d}</span></div>`).join("")}${cons.map(([t, d]) => `<div class="claim bad"><b>− ${t}</b><span class="small">${d}</span></div>`).join("")}</div>`
      : `<p class="small muted">Ничем особенным не выделяется.</p>`}
    ${isRec && (f.ingredients || []).length ? `<h3>Состав</h3>${f.ingredients.map((i) => `<div class="ent"><span class="nm">${esc(i.name)}</span><span class="k">${r0(i.grams)} г</span></div>`).join("")}
      <p class="small muted">Сырой вес ${r0(f.ingredients.reduce((s, i) => s + Number(i.grams || 0), 0))} г${f.cooked_g ? `, готовый ${r0(f.cooked_g)} г` : ""}</p>` : ""}
    ${(f.aliases || []).length ? `<p class="small muted">Ещё называют: ${f.aliases.map(esc).join(", ")}</p>` : ""}
    <div class="row"><span class="grow"></span><button value="cancel" formnovalidate>Закрыть</button></div>`,
  async () => {},
  () => { $("#cedit").onclick = () => (isRec ? editRecipe(f) : editFood(f)); });
}

// ---------- Продукты и рецепты ----------
const FIELDS = [["kcal", "Ккал"], ["protein", "Белки, г"], ["fat", "Жиры, г"], ["carbs", "Углеводы, г"], ["fiber", "Клетчатка, г"], ["satfat", "Насыщ. жиры, г"], ["chol", "Холестерин, мг"]];

function editFood(f = {}, opts = {}) {
  if (f.kind === "recipe") return editRecipe(f);
  modal(`<h2>${f.id ? "Продукт" : "Новый продукт"}</h2>
    <label class="f">Название<input name="name" required value="${esc(f.name || "")}" placeholder="например, ленивые голубцы со свининой"></label>
    <div class="row fillbtns"><label class="btn center">${icon("camera")}По фото<input type="file" name="photo" accept="image/*" hidden></label>
      <button type="button" id="websearch">${icon("search")}Найти в сети</button></div>
    <p class="small muted" id="scanNote" hidden></p>
    <label class="f">Другие названия через запятую<input name="aliases" value="${esc((f.aliases || []).join(", "))}"></label>
    <div class="f"><span>Подходит для</span><div class="chips" style="flex-wrap:wrap;margin-top:4px">${N.MEALS.map((m) => `<label class="chip chk"><input type="checkbox" name="meal_${m}" ${(f.meals || []).includes(m) ? "checked" : ""}>${m}</label>`).join("")}</div>
      <span class="small muted">По отметкам «Часто едите» показывает продукт только в эти приёмы. Без отметок — там, где вы его ели.</span></div>
    <label class="f">Группа<select name="category"><option value="">—</option>${N.CATEGORIES.map(([k, l]) => `<option value="${k}" ${f.category === k ? "selected" : ""}>${l}</option>`).join("")}</select></label>
    <div class="grid2"><label class="f">Значения указаны<select name="basis"><option value="100">на 100 г</option><option value="portion">на порцию</option></select></label>
    <label class="f" id="bwWrap" hidden>Вес порции, г<input name="basis_g" type="text" inputmode="decimal" autocomplete="off"></label></div>
    <div class="grid2">${FIELDS.map(([k, l]) => `<label class="f">${l}<input name="${k}" type="text" inputmode="decimal" autocomplete="off" value="${f[k] ?? ""}" ${k === "kcal" ? "required" : ""}></label>`).join("")}</div>
    <div class="grid2"><label class="f">Вес 1 шт, г<input name="piece_g" type="text" inputmode="decimal" autocomplete="off" value="${f.piece_g ?? ""}"></label>
    <label class="f">Обычная порция, г<input name="portion_g" type="text" inputmode="decimal" autocomplete="off" value="${f.portion_g ?? ""}"></label></div>
    <div class="row">${f.id ? `<button value="del" formnovalidate class="bad">Удалить</button>` : ""}<span class="grow"></span><button value="cancel" formnovalidate>Отмена</button><button class="primary" value="ok">Сохранить</button></div>`,
  async (btn, form) => {
    if (btn === "del") { if (!confirm("Удалить продукт из общей базы?")) return false; await q(S.sb.from("foods").delete().eq("id", f.id)); }
    else {
      const row = { name: form.name.value.trim(), aliases: form.aliases.value.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
        piece_g: Number(form.piece_g.value) || null, portion_g: Number(form.portion_g.value) || null, category: form.category.value || null, ...mealsRow(form, f) };
      const bg = Number(form.basis_g.value);
      if (form.basis.value === "portion" && !bg) { toast("Укажите вес порции"); return false; }
      const kf = form.basis.value === "portion" ? 100 / bg : 1;
      for (const [k] of FIELDS) row[k] = Math.round((Number(form[k].value) || 0) * kf * 10) / 10;
      if (form.basis.value === "portion" && !row.portion_g) row.portion_g = bg;
      if (f.id) await foodsWrite(row, (r) => S.sb.from("foods").update(r).eq("id", f.id));
      else await foodsWrite(row, (r) => S.sb.from("foods").insert(r));
      await refreshFoods();
      opts.onSaved?.(row.name);
      return;
    }
    await refreshFoods();
  }, (form) => {
    form.basis.onchange = () => ($("#bwWrap").hidden = form.basis.value !== "portion");
    form.photo.onchange = () => form.photo.files[0] && scanLabel(form.photo.files[0], form);
    if (opts.file) setTimeout(() => scanLabel(opts.file, form), 0);
    $("#websearch").onclick = () => webSearch(form);
  });
}

// Фото этикетки прямо из ввода еды: распознать → сохранить продукт в базу → добавить в текст, остаётся вписать вес
function photoToDraft() {
  const inp = document.createElement("input");
  inp.type = "file"; inp.accept = "image/*";
  inp.onchange = () => {
    const file = inp.files[0];
    if (!file) return;
    editFood({}, { file, onSaved: (name) => addToDraft(name) });
  };
  inp.click();
}

// Фото этикетки → функция Supabase label-scan → поля формы
async function callFn(name, body, seconds) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), seconds * 1000);
  const stop = new Promise((resolve) => ctl.signal.addEventListener("abort", () => resolve(null)));
  let res;
  try { res = await Promise.race([S.sb.functions.invoke(name, { body, signal: ctl.signal }), stop]); }
  finally { clearTimeout(timer); }
  if (ctl.signal.aborted) throw new Error(`Не получилось за ${seconds} секунд. Проверьте интернет и нажмите «Повторить».`);
  const { data, error } = res;
  if (error) {
    let msg = error.message;
    try { msg = (await error.context.json()).error || msg; } catch {}
    if (/not found|404/i.test(msg)) msg = "Эта функция ещё не установлена в Supabase.";
    if (/fetch|network|load failed|failed to send/i.test(msg)) msg = "Нет связи с сервером. Проверьте интернет и нажмите «Повторить».";
    throw new Error(msg);
  }
  return data;
}
function showFail(note, e, retry) {
  note.className = "small bad"; note.textContent = e.message + " ";
  const again = document.createElement("button");
  again.type = "button"; again.className = "link"; again.textContent = "Повторить";
  again.onclick = retry;
  note.appendChild(again);
}

// «Найти в сети»: усреднённые значения на 100 г по названию
async function webSearch(form) {
  const query = form.name.value.trim();
  if (!query) { form.name.focus(); toast("Напишите название, например «ленивые голубцы со свининой»"); return; }
  const note = $("#scanNote"), btn = $("#websearch");
  note.hidden = false; note.className = "small muted"; note.innerHTML = `<span class="spin" aria-hidden="true"></span>Ищу «${esc(query)}» в сети… обычно 10–20 секунд`;
  btn.disabled = true;
  try {
    const data = await callFn("food-search", { query }, 60);
    if (!data.found) throw new Error(data.note || "Ничего не нашлось. Попробуйте назвать блюдо иначе.");
    for (const [k] of FIELDS) form[k].value = data[k] ?? "";
    form.basis.value = "100"; form.basis.onchange();
    const range = data.kcal_min != null && data.kcal_max != null && data.kcal_max > data.kcal_min ? ` В источниках от ${r0(data.kcal_min)} до ${r0(data.kcal_max)} ккал на 100 г.` : "";
    note.className = "small muted";
    note.innerHTML = `Средние значения на 100 г.${range} ${esc(data.note || "")} Проверьте и сохраните.` +
      (data.sources?.length ? `<br>Источники: ${data.sources.map((x) => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title || new URL(x.url).hostname)}</a>`).join(", ")}` : "");
  } catch (e) {
    showFail(note, e, () => webSearch(form));
  }
  btn.disabled = false;
}

async function scanLabel(file, form) {
  const note = $("#scanNote");
  note.hidden = false; note.className = "small muted scanning"; note.innerHTML = `<span class="spin" aria-hidden="true"></span>Читаю этикетку… обычно 5–10 секунд`;
  const btn = form.photo.closest("label"); btn.classList.add("busy");
  try {
    const image = await shrinkImage(file, 1600);
    const data = await callFn("label-scan", { image, mediaType: "image/jpeg" }, 45);
    if (!data.found) throw new Error("На фото не видно таблицы пищевой ценности. Попробуйте снять её ближе.");
    if (data.name && !form.name.value) form.name.value = data.name;
    for (const [k] of FIELDS) if (data[k] != null) form[k].value = data[k];
    form.basis.value = data.basis === "portion" ? "portion" : "100";
    form.basis.onchange();
    if (data.basis === "portion" && data.portion_g) form.basis_g.value = data.portion_g;
    note.textContent = "Проверьте цифры и сохраните." + (data.note ? " " + data.note : "");
    note.className = "small muted";
  } catch (e) {
    showFail(note, e, () => scanLabel(file, form));
  }
  btn.classList.remove("busy");
  form.photo.value = "";
}

function shrinkImage(file, max) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL("image/jpeg", 0.85).split(",")[1]);
    };
    img.onerror = () => reject(new Error("Не удалось открыть фото"));
    img.src = URL.createObjectURL(file);
  });
}

function editRecipe(f = {}, opts = {}) {
  composeDish({ recipe: f, ...opts });
}

async function refreshFoods() {
  const foods = await fetchAll(() => S.sb.from("foods").select("*").order("name"));
  setFoods(foods);
  localStorage.setItem("foods", JSON.stringify(foods));
  if (S.tab === "today" && !$("#modal").open) { S.rows.forEach(parseRow); drawRows(); }
  if (S.tab === "base") renderBase();
}

// ---------- Итоги недели ----------
// В первый заход на неделе (с понедельника) приложение само собирает сводку за прошлую неделю
// и просит у ИИ короткий разбор. Разбор хранится в weekly_reviews и показывается карточкой, пока не нажмёшь «Понятно».
function mondayOf(day) { const d = new Date(day + "T12:00:00").getDay(); return N.addDays(day, -((d + 6) % 7)); }
function weeklyHTML(r, withBtn) {
  const v = r.review || {};
  const li = (arr, cls) => (arr || []).map((t) => `<div class="rec ${cls}">${esc(t)}</div>`).join("");
  const from = new Date(r.week_start + "T12:00:00"), to = new Date(N.addDays(r.week_start, 6) + "T12:00:00");
  const f = (d) => d.toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
  return `<section class="card weekly"><div class="row between"><h2 style="margin:0">${esc(v.title || "Итоги недели")}</h2><span class="small muted">${f(from)} – ${f(to)}</span></div>
    <div style="margin-top:8px">${li(v.wins, "good")}${li(v.gaps, "warn")}${v.focus ? `<div class="rec info"><b>На эту неделю:</b> ${esc(v.focus)}</div>` : ""}</div>
    ${withBtn ? `<button class="wide" id="wseen" style="margin-top:12px">Понятно</button>` : ""}</section>`;
}
async function weeklySummary(week) {
  const end = N.addDays(week, 6);
  const [entries, acts, ms] = await Promise.all([
    fetchAll(() => S.sb.from("entries").select("day,name,grams,kcal,protein,fat,carbs,fiber,chol,satfat").gte("day", week).lte("day", end)),
    fetchAll(() => S.sb.from("activities").select("day,kind,minutes,kcal").gte("day", week).lte("day", end)),
    q(S.sb.from("measurements").select("day,weight,waist,hips,chest").gte("day", N.addDays(week, -28)).lte("day", end).order("day")),
  ]);
  const days = [];
  for (let d = week; d <= end; d = N.addDays(d, 1)) {
    const t = N.sumRows(entries.filter((e) => e.day === d));
    if (t.kcal > 0) days.push({ day: d, ...Object.fromEntries(N.NKEYS.map((k) => [k, Math.round(t[k] * 10) / 10])) });
  }
  if (days.length < 3) return null;
  const avg = Object.fromEntries(N.NKEYS.map((k) => [k, Math.round(days.reduce((a, d) => a + d[k], 0) / days.length * 10) / 10]));
  const top = Object.fromEntries(["kcal", "protein", "fiber", "satfat", "chol"].map((k) => [k, N.topSources(entries, k, 4)]));
  const often = [...entries.reduce((m, e) => m.set(e.name, (m.get(e.name) || 0) + 1), new Map())].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([n]) => n);
  const series = (k) => ms.filter((m) => m[k] != null).map((m) => ({ day: m.day, v: Number(m[k]) }));
  const ch = (k) => { const a = series(k); return a.length ? { first: a[0], last: a.at(-1) } : null; };
  const p = S.profile || {}, ov = p.overrides || {};
  return {
    week: { from: week, to: end }, days_logged: days.length,
    person: { sex: p.sex, age: p.birth_year ? new Date().getFullYear() - p.birth_year : null, goal: p.goal, target_weight: p.target_weight, goal_waist: ov.goal_waist, goal_hips: ov.goal_hips },
    targets: S.targets, avg, days, top_sources: top, often_eaten: often,
    activity: { sessions: acts.length, minutes: acts.reduce((a, x) => a + Number(x.minutes || 0), 0), kcal: acts.reduce((a, x) => a + Number(x.kcal || 0), 0) },
    weight: ch("weight"), waist: ch("waist"), hips: ch("hips"),
  };
}
let weeklyBusy = null; // идёт разбор: «Обновить» дождётся его, чтобы не оборвать
async function weeklyReview(force) {
  const week = N.addDays(mondayOf(N.isoDay()), -7);
  const box = $("#weekly");
  if (!box || weeklyBusy) return;
  const { data: have, error } = await S.sb.from("weekly_reviews").select("*").eq("week_start", week).maybeSingle();
  if (error) return; // таблицы ещё нет
  let r = have;
  if (!r) {
    const key = "wr_fail_" + week; // пауза на час только после настоящей ошибки функции
    if (!force && Date.now() - Number(localStorage.getItem(key) || 0) < 3600e3) return;
    const summary = await weeklySummary(week);
    if (!summary || !$("#weekly")) return; // меньше трёх дней с записями — разбирать нечего
    box.innerHTML = `<section class="card"><p class="muted" style="margin:0"><span class="spin"></span>Готовлю итоги прошлой недели…</p></section>`;
    let done;
    weeklyBusy = new Promise((res) => (done = res));
    try {
      const review = await callFn("weekly-review", { summary }, 40);
      const { data, error: e2 } = await S.sb.from("weekly_reviews").upsert({ user_id: S.user.id, week_start: week, review }, { onConflict: "user_id,week_start" }).select().single();
      if (e2) throw new Error("Не удалось сохранить разбор.");
      r = data;
      localStorage.removeItem(key);
    } catch (e) {
      localStorage.setItem(key, String(Date.now()));
      if ($("#weekly")) {
        box.innerHTML = `<section class="card"><p style="margin:0 0 12px">Итоги недели не получились: ${esc(e.message || "ошибка")}</p><button class="wide" id="wretry">Повторить</button></section>`;
        $("#wretry").onclick = () => weeklyReview(true);
      }
      return;
    } finally { weeklyBusy = null; done(); }
  }
  if (r.seen || !$("#weekly")) { box.innerHTML = ""; return; }
  box.innerHTML = weeklyHTML(r, true);
  $("#wseen").onclick = async () => {
    animateHeight(box, () => (box.innerHTML = ""));
    await S.sb.from("weekly_reviews").update({ seen: true }).eq("week_start", week);
  };
}

// ---------- Анализ ----------
async function renderStats() {
  app.innerHTML = `<p class="muted center pad">Считаю…</p>`;
  const to = N.isoDay(), from = N.addDays(to, -(S.period - 1));
  const [entries, acts, weights] = await Promise.all([
    fetchAll(() => S.sb.from("entries").select("day,name,kcal,protein,fat,carbs,fiber,chol,satfat").gte("day", from).lte("day", to)),
    fetchAll(() => S.sb.from("activities").select("day,kcal,minutes").gte("day", from).lte("day", to)),
    q(S.sb.from("measurements").select("day,weight,waist,hips,chest").gte("day", N.addDays(to, -365)).order("day")),
  ]);
  const allMs = weightsAll(weights), ovG = S.profile.overrides || {};
  // вес за выбранный период (с запасом неделя), обхваты меняются медленно: за год
  const weightsP = allMs.weight.filter((w) => w.day >= N.addDays(from, -7));
  const days = [];
  for (let d = from; d <= to; d = N.addDays(d, 1)) days.push({ day: d, ...N.sumRows(entries.filter((e) => e.day === d)) });
  const logged = days.filter((d) => d.kcal > 0);
  const avg = N.sumRows(logged);
  for (const k of N.NKEYS) avg[k] = logged.length ? avg[k] / logged.length : 0;
  const recs = N.recommendations({ profile: S.profile, targets: S.targets, days, entries, weights: weightsP });
  const pk = avg.protein * 4, fk = avg.fat * 9, ck = avg.carbs * 4, sum = pk + fk + ck || 1;
  const actMin = acts.reduce((s, a) => s + Number(a.minutes || 0), 0), actK = acts.reduce((s, a) => s + Number(a.kcal || 0), 0);
  const kcalSrc = N.topSources(entries, "kcal", 5);

  app.innerHTML = `<h1 style="margin-bottom:12px">Анализ</h1>
    <div class="seg">${[[7, "Неделя"], [30, "Месяц"], [90, "3 месяца"]].map(([p, l]) => `<button data-p="${p}" class="${p === S.period ? "on" : ""}">${l}</button>`).join("")}</div>
    <div id="wlast"></div>
    <section class="card"><h2>Рекомендации</h2>${recs.map((r) => `<div class="rec ${r.level}">${esc(r.text)}</div>`).join("")}</section>
    <section class="card"><h2>Калории по дням</h2>${kcalChart(days, S.targets.kcal)}<div class="tip" id="tip1">Нажмите на столбик, чтобы увидеть число</div></section>
    <section class="card"><h2>В среднем за день</h2><p class="small muted" style="margin-top:-6px">по ${logged.length} дням с записями</p>${barsHTML(avg, S.targets)}</section>
    <section class="card"><h2>Баланс БЖУ по калориям</h2>
      <div class="kpis"><div><div class="v">${r0((pk / sum) * 100)}%</div><div class="l">белки</div></div><div><div class="v">${r0((fk / sum) * 100)}%</div><div class="l">жиры</div></div><div><div class="v">${r0((ck / sum) * 100)}%</div><div class="l">углеводы</div></div></div>
      ${kcalSrc.length ? `<h3>Больше всего калорий дают</h3><p style="margin:0">${kcalSrc.map(esc).join(", ")}</p>` : ""}</section>
    ${allMs.weight.length ? `<section class="card"><h2>Вес</h2>${weightsP.length >= 2 ? seriesChart(weightsP, "weight", "кг", S.profile.target_weight, "Вес")
      : `<p class="muted">Последнее взвешивание: ${allMs.weight.at(-1).weight} кг. График появится после второго.</p>`}<div class="tip"></div></section>` : ""}
    ${girthHTML(allMs, ovG)}
    <section class="card"><h2>Активность</h2><div class="kpis"><div><div class="v">${acts.length}</div><div class="l">занятий</div></div><div><div class="v">${r0(actMin / 60 * 10) / 10}</div><div class="l">часов</div></div><div><div class="v">${r0(actK)}</div><div class="l">ккал</div></div></div></section>`;
  $$(".seg button").forEach((b) => (b.onclick = () => { S.period = Number(b.dataset.p); renderStats(); }));
  if ($("#toBody")) $("#toBody").onclick = () => go("body");
  S.sb.from("weekly_reviews").select("*").order("week_start", { ascending: false }).limit(1).then(({ data }) => {
    if (data?.[0] && $("#wlast")) $("#wlast").innerHTML = weeklyHTML(data[0], false);
  });
  $$("svg [data-tip]").forEach((el) => (el.onclick = el.onmouseenter = () => {
    const tip = el.closest("section").querySelector(".tip");
    tip.textContent = el.dataset.tip;
  }));
}

function kcalChart(days, target) {
  const W = 340, H = 150, pl = 34, pb = 18, ih = H - pb - 6;
  const max = Math.max(target * 1.3, ...days.map((d) => d.kcal)) || 1;
  const bw = (W - pl) / days.length;
  const y = (v) => 6 + ih - (v / max) * ih;
  const step = max > 3000 ? 1000 : 500;
  let g = "";
  for (let v = 0; v <= max; v += step) g += `<line class="grid" x1="${pl}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text x="${pl - 4}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
  const bars = days.map((d, i) => {
    const h = Math.max(0, y(0) - y(d.kcal)), x = pl + i * bw + bw * 0.15, w = Math.max(bw * 0.7, 1);
    const over = d.kcal > target * 1.1;
    const lab = new Date(d.day + "T12:00:00").toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
    return `<g data-tip="${lab}: ${r0(d.kcal)} ккал" style="cursor:pointer"><rect x="${pl + i * bw}" y="6" width="${bw}" height="${ih}" fill="transparent"/>
      ${d.kcal ? `<rect x="${x}" y="${y(d.kcal)}" width="${w}" height="${h}" rx="${Math.min(3, w / 2)}" fill="${over ? "var(--bad)" : "var(--accent)"}"/>` : ""}</g>`;
  }).join("");
  const every = Math.ceil(days.length / 7);
  const xl = days.map((d, i) => (i % every === 0 ? `<text x="${pl + i * bw + bw / 2}" y="${H - 4}" text-anchor="middle">${Number(d.day.slice(8))}</text>` : "")).join("");
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Калории по дням">${g}${bars}
    <line x1="${pl}" x2="${W}" y1="${y(target)}" y2="${y(target)}" stroke="var(--ink)" stroke-dasharray="4 3" stroke-width="1.5"/>
    <text class="lbl" x="${W}" y="${y(target) - 4}" text-anchor="end">норма ${target}</text>${xl}</svg>`;
}

const GIRTH = [["waist", "Талия", "goal_waist"], ["hips", "Бёдра", "goal_hips"], ["chest", "Грудь", null]];
function weightsAll(ms) {
  const out = {};
  for (const k of ["weight", "waist", "hips", "chest"]) out[k] = ms.filter((m) => m[k] != null).map((m) => ({ day: m.day, [k]: Number(m[k]) }));
  return out;
}
function girthHTML(all, ov) {
  const have = GIRTH.filter(([k]) => all[k].length);
  const goals = GIRTH.some(([, , g]) => g && ov[g]);
  if (!have.length) return goals ? `<section class="card"><h2>Обхваты</h2><p class="muted">Чтобы видеть путь к цели по талии и бёдрам, введите текущие обхваты.</p>
    <button class="primary wide" id="toBody">Ввести обхваты</button></section>` : "";
  return `<section class="card"><h2>Обхваты, см</h2>${have.map(([k, l, g]) => {
    const pts = all[k], goal = g ? ov[g] : null, last = pts.at(-1)[k];
    const head = `<div class="row between" style="margin-top:8px"><b>${l}</b><span class="small muted">${pts.length >= 2 ? `${pts[0][k]} → ${last}` : `сейчас ${last}`}${goal ? `, цель ${goal}` : ""}</span></div>`;
    return head + (pts.length >= 2 ? seriesChart(pts, k, "см", goal, l) : `<p class="small muted" style="margin:4px 0 8px">График появится после второго замера.</p>`);
  }).join("")}<div class="tip"></div></section>`;
}
function seriesChart(ws, key, unit, target, label) {
  const W = 340, H = 150, pl = 34, pb = 18, ih = H - pb - 10;
  const vals = ws.map((w) => Number(w[key])).concat(target ? [Number(target)] : []);
  const lo = Math.floor(Math.min(...vals) - (unit === "кг" ? 1 : 2)), hi = Math.ceil(Math.max(...vals) + (unit === "кг" ? 1 : 2));
  const t0 = Date.parse(ws[0].day), t1 = Date.parse(ws[ws.length - 1].day) || t0 + 1;
  const x = (d) => pl + ((Date.parse(d) - t0) / Math.max(t1 - t0, 1)) * (W - pl - 6);
  const y = (v) => 10 + ih - ((v - lo) / (hi - lo)) * ih;
  const step = hi - lo > 10 ? 5 : hi - lo > 4 ? 2 : 1;
  let g = "";
  for (let v = lo; v <= hi; v += step) g += `<line class="grid" x1="${pl}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text x="${pl - 4}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
  const path = ws.map((w, i) => `${i ? "L" : "M"}${x(w.day).toFixed(1)},${y(w[key]).toFixed(1)}`).join("");
  const dots = ws.map((w) => `<circle cx="${x(w.day)}" cy="${y(w[key])}" r="4" fill="var(--accent)" stroke="var(--card)" stroke-width="2" data-tip="${new Date(w.day + "T12:00:00").toLocaleDateString("ru-RU", { day: "numeric", month: "short" })}: ${w[key]} ${unit}" style="cursor:pointer"/>`).join("");
  const tl = target ? `<line x1="${pl}" x2="${W}" y1="${y(target)}" y2="${y(target)}" stroke="var(--good)" stroke-dasharray="4 3" stroke-width="1.5"/><text class="lbl" x="${W}" y="${y(target) - 4}" text-anchor="end">цель ${target}</text>` : "";
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}">${g}${tl}<path d="${path}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/>${dots}</svg>`;
}

// ---------- Тело ----------
async function renderBody() {
  app.innerHTML = `<p class="muted center pad">Загрузка…</p>`;
  const [ms, acts] = await Promise.all([
    q(S.sb.from("measurements").select("*").order("day", { ascending: false }).limit(60)),
    q(S.sb.from("activities").select("*").gte("day", N.addDays(N.isoDay(), -6)).order("day", { ascending: false })),
  ]);
  const today = ms.find((m) => m.day === N.isoDay()) || {};
  const ws = ms.filter((m) => m.weight != null).reverse();
  const start = ws[0]?.weight, cur = ws[ws.length - 1]?.weight, tgt = S.profile.target_weight;
  const rate = N.linearRate(ws.slice(-20).map((w) => ({ t: Date.parse(w.day), v: Number(w.weight) })));
  const ov = S.profile.overrides || {};
  const goalRows = [["waist", "Талия", ov.goal_waist], ["hips", "Бёдра", ov.goal_hips]].filter(([, , g]) => g).map(([k, l, g]) => {
    const vals = ms.filter((m) => m[k] != null).reverse();
    if (!vals.length) return `<div class="row between small" style="margin-top:12px"><span>${l}: цель ${g} см</span><span class="muted">нет замеров</span></div>`;
    const s0 = Number(vals[0][k]), c = Number(vals[vals.length - 1][k]);
    const done = s0 === g ? 1 : Math.max(0, Math.min(1, (s0 - c) / (s0 - g)));
    return `<div class="row between small" style="margin-top:12px"><span><b>${l}</b> ${s0} → ${c} см, цель ${g}</span><span>${c - g > 0 ? "ещё " + r1(c - g) + " см" : "цель достигнута"}</span></div>
      <div class="progress" style="margin-top:4px"><div style="width:${done * 100}%"></div></div>`;
  }).join("");
  let prog = "";
  if (start && cur && tgt && start !== Number(tgt)) {
    const done = Math.max(0, Math.min(1, (start - cur) / (start - tgt)));
    const left = r1(cur - tgt);
    let eta = "";
    if (rate && Math.sign(rate) === Math.sign(tgt - cur) && Math.abs(rate) > 0.02) {
      const weeks = Math.abs((cur - tgt) / rate);
      eta = `Цель примерно к ${new Date(Date.now() + weeks * 7 * 864e5).toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" })}`;
    }
    prog = `<div class="progress"><div style="width:${done * 100}%"></div></div>
      <div class="row between small"><span>${r0(done * 100)}% пути</span><span>${left > 0 ? "осталось " + left : "сверх цели " + -left} кг</span></div>
      ${eta ? `<p class="small muted">${eta}</p>` : ""}`;
  }
  const MF = [["weight", "Вес, кг"], ["waist", "Талия, см"], ["chest", "Грудь, см"], ["hips", "Бёдра, см"], ["thigh", "Бедро, см"], ["arm", "Рука, см"]];
  const hist = ms.slice(0, 12);
  app.innerHTML = `<h1 style="margin-bottom:12px">Тело и активность</h1>
    <section class="card"><h2>Прогресс</h2>
      <div class="kpis"><div><div class="l">старт</div><div class="v">${start ?? "—"}</div></div><div><div class="l">сейчас</div><div class="v">${cur ?? "—"}</div></div><div><div class="l">цель</div><div class="v">${tgt ?? "—"}</div></div></div>
      ${prog}${rate != null && ws.length >= 3 ? `<p class="small muted">Темп: ${rate > 0 ? "+" : ""}${r1(rate * 100) / 100} кг в неделю</p>` : ""}${goalRows}
    </section>
    <section class="card"><h2>Замер за сегодня</h2>
      <form id="mf"><div class="grid3">${MF.map(([k, l]) => `<label class="f">${l}<input name="${k}" type="text" inputmode="decimal" autocomplete="off" value="${today[k] ?? ""}"></label>`).join("")}</div>
      <button class="primary wide">Сохранить замер</button></form></section>
    <section class="card"><h2>Активность</h2>
      <form id="af"><div class="grid2"><label class="f">Вид<select name="kind">${N.ACTS.map(([n, m]) => `<option value="${m}">${n}</option>`).join("")}</select></label>
      <label class="f">Минут<input name="min" type="number" inputmode="numeric" value="30"></label></div>
      <div class="row"><span class="grow small muted" id="ak"></span><button class="primary">Добавить</button></div></form>
      ${acts.length ? `<h3>Последние 7 дней</h3>${acts.map((a) => `<div class="ent"><span class="nm">${esc(a.kind)} <span class="g">${dayLabel(a.day)} · ${r0(a.minutes)} мин</span></span><span class="k">${r0(a.kcal)} ккал</span></div>`).join("")}` : ""}
    </section>
    ${hist.length ? `<section class="card"><h2>История замеров</h2><table><tr><th>Дата</th>${MF.map(([, l]) => `<th>${l.split(",")[0]}</th>`).join("")}</tr>
      ${hist.map((m) => `<tr><td>${new Date(m.day + "T12:00:00").toLocaleDateString("ru-RU", { day: "numeric", month: "short" })}</td>${MF.map(([k]) => `<td>${m[k] ?? ""}</td>`).join("")}</tr>`).join("")}</table></section>` : ""}`;

  $("#mf").onsubmit = async (ev) => {
    ev.preventDefault();
    const f = ev.target, row = { day: N.isoDay(), user_id: S.user.id };
    for (const [k] of MF) row[k] = f[k].value === "" ? null : Number(f[k].value);
    await q(S.sb.from("measurements").upsert(row, { onConflict: "user_id,day" }));
    if (row.weight) { S.weight = row.weight; await saveTargets(); }
    toast("Замер сохранён"); renderBody();
  };
  const af = $("#af");
  const calc = () => N.actKcal(Number(af.kind.value), Number(af.min.value) || 0, S.weight);
  const showK = () => ($("#ak").textContent = `≈ ${calc()} ккал`);
  af.kind.onchange = af.min.oninput = showK; showK();
  af.onsubmit = async (ev) => {
    ev.preventDefault();
    await q(S.sb.from("activities").insert({ day: N.isoDay(), kind: af.kind.selectedOptions[0].text, minutes: Number(af.min.value) || 0, kcal: calc() }));
    toast("Активность добавлена"); renderBody();
  };
}

// ---------- База и профиль ----------
let baseQuery = "";
const baseUI = { open: new Set(["recipe"]), select: false, picked: new Set() };
function foodRow(f) {
  const on = baseUI.picked.has(f.id);
  return `<div class="food" data-id="${f.id}">${baseUI.select ? `<input type="checkbox" ${on ? "checked" : ""} aria-label="Выбрать ${esc(f.name)}" style="width:22px;height:22px;flex:none">` : ""}
    <div class="nm">${esc(f.name)}${f.kind === "recipe" ? '<span class="tag">рецепт</span>' : ""}
    <div class="meta">${r0(f.kcal)} ккал · Б ${r1(f.protein)} · Ж ${r1(f.fat)} · У ${r1(f.carbs)} · Кл ${r1(f.fiber)} на 100 г</div></div></div>`;
}
function renderBase() {
  const byName = (a, b) => a.name.localeCompare(b.name, "ru");
  let listHTML;
  if (baseQuery) {
    const hits = N.searchFoods(S.index, baseQuery, 60).map((h) => h.food);
    listHTML = hits.length ? hits.map(foodRow).join("") : `<p class="muted">Ничего не нашлось.</p>`;
  } else {
    // все продукты по группам; домашние блюда первыми
    const groups = [["recipe", "Мои блюда и рецепты", S.foods.filter((f) => f.kind === "recipe")]];
    for (const [k, l] of N.CATEGORIES) groups.push([k, l, S.foods.filter((f) => f.kind !== "recipe" && f.category === k)]);
    const known = new Set(N.CATEGORIES.map(([k]) => k));
    groups.push(["none", "Без группы", S.foods.filter((f) => f.kind !== "recipe" && !known.has(f.category))]);
    listHTML = groups.filter(([, , items]) => items.length).map(([k, l, items]) => `<details data-g="${k}" ${baseUI.open.has(k) ? "open" : ""}>
      <summary class="row between" style="padding:12px 0;cursor:pointer;font-weight:600"><span>${l}</span><span class="muted small">${items.length}</span></summary>
      ${items.sort(byName).map(foodRow).join("")}</details>`).join("");
  }
  const n = baseUI.picked.size;
  app.innerHTML = `<h1 style="margin-bottom:12px">База</h1>
    <section class="card">
      <div class="row" style="margin-bottom:8px"><input id="sq" type="search" placeholder="Поиск: ${S.foods.length} продуктов и рецептов" value="${esc(baseQuery)}"></div>
      <div class="row" style="margin-bottom:6px">${baseUI.select
        ? `<button class="grow" id="bcancel">Готово</button><button class="grow bad" id="bdel" ${n ? "" : "disabled"}>Удалить${n ? " (" + n + ")" : ""}</button>`
        : `<button class="grow" id="nf">${icon("plus")}Продукт</button><button class="grow" id="nr">${icon("plus")}Рецепт</button><button id="bsel">Выбрать</button>`}</div>
      ${baseUI.select ? `<p class="small muted" style="margin:4px 0">Отметьте продукты, которые хотите убрать из общей базы. Записи в дневниках останутся.</p>` : ""}
      <div id="fl">${listHTML}</div>
    </section>
    <section class="card"><h2>Мои параметры и нормы</h2>
      <p class="small muted" style="margin-top:-4px">${esc(S.profile.name || "")}: ${S.targets.kcal} ккал, Б ${S.targets.protein}, Ж ${S.targets.fat}, У ${S.targets.carbs}, клетчатка ${S.targets.fiber} г</p>
      <button class="wide" id="pe">Изменить параметры и нормы</button></section>
    <section class="card"><h2>Виджет на iPhone</h2>
      <p class="small">Скрипт для приложения Scriptable лежит в репозитории, файл <code>scriptable/nutrition-widget.js</code>. Инструкция в README.</p>
      <button class="wide" id="out">Выйти из аккаунта</button>
      <p class="small muted" style="text-align:center;margin:10px 0 0">Версия ${APP_VERSION}</p></section>`;
  const sq = $("#sq");
  sq.oninput = () => { baseQuery = sq.value; const pos = sq.selectionStart; renderBase(); const el = $("#sq"); el.focus(); el.setSelectionRange(pos, pos); };
  $$("#fl details").forEach((d) => { smoothDetails(d); d.ontoggle = () => (d.open ? baseUI.open.add(d.dataset.g) : baseUI.open.delete(d.dataset.g)); });
  if (baseUI.select) {
    $("#bcancel").onclick = () => { baseUI.select = false; baseUI.picked.clear(); renderBase(); };
    $("#bdel").onclick = async () => {
      const ids = [...baseUI.picked];
      const names = S.foods.filter((f) => baseUI.picked.has(f.id)).map((f) => f.name);
      if (!ids.length || !confirm(`Удалить из общей базы (${ids.length}): ${names.slice(0, 8).join(", ")}${names.length > 8 ? "…" : ""}?\nОни пропадут и у второго человека.`)) return;
      await q(S.sb.from("foods").delete().in("id", ids));
      baseUI.select = false; baseUI.picked.clear();
      toast(`Удалено: ${ids.length}`);
      await refreshFoods();
    };
    $$(".food").forEach((el) => (el.onclick = (ev) => {
      const id = S.foods.find((f) => String(f.id) === el.dataset.id)?.id;
      baseUI.picked.has(id) ? baseUI.picked.delete(id) : baseUI.picked.add(id);
      el.querySelector("input").checked = baseUI.picked.has(id);
      const b = $("#bdel"), k = baseUI.picked.size;
      b.disabled = !k; b.textContent = "Удалить" + (k ? ` (${k})` : "");
      if (ev.target.tagName === "INPUT") ev.stopPropagation();
    }));
  } else {
    $("#nf").onclick = () => editFood();
    $("#nr").onclick = () => editRecipe();
    $("#bsel").onclick = () => { baseUI.select = true; renderBase(); };
    $$(".food").forEach((el) => (el.onclick = () => showCard(S.foods.find((f) => String(f.id) === el.dataset.id))));
  }
  $("#pe").onclick = () => renderProfile(false);
  $("#out").onclick = async () => { await S.sb.auth.signOut(); location.reload(); };
}

function renderProfile(first) {
  const p = S.profile || {};
  const ov = p.overrides || {};
  $("#tabs").hidden = first;
  const auto = N.computeTargets({ ...p, overrides: {} }, S.weight);
  app.innerHTML = `<h1 style="margin-bottom:12px">${first ? "Знакомство" : "Параметры"}</h1>
    <form id="pf" class="card">
      <label class="f">Имя<input name="name" required value="${esc(p.name || "")}"></label>
      <div class="grid2"><label class="f">Пол<select name="sex"><option value="m" ${p.sex !== "f" ? "selected" : ""}>Мужской</option><option value="f" ${p.sex === "f" ? "selected" : ""}>Женский</option></select></label>
      <label class="f">Год рождения<input name="birth_year" type="number" inputmode="numeric" required value="${p.birth_year ?? ""}"></label>
      <label class="f">Рост, см<input name="height_cm" type="text" inputmode="decimal" autocomplete="off" required value="${p.height_cm ?? ""}"></label>
      <label class="f">Вес сейчас, кг<input name="weight" type="text" inputmode="decimal" autocomplete="off" placeholder="если не знаете — пусто" value="${S.weight ?? ""}"></label></div>
      <label class="f">Активность без учёта записанных тренировок<select name="activity">${N.ACTIVITY.map(([v, l]) => `<option value="${v}" ${Number(p.activity ?? 1.2) === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <div class="grid2"><label class="f">Цель<select name="goal"><option value="lose" ${p.goal === "lose" ? "selected" : ""}>Снизить вес</option><option value="maintain" ${!p.goal || p.goal === "maintain" ? "selected" : ""}>Удержать вес</option><option value="gain" ${p.goal === "gain" ? "selected" : ""}>Набрать вес</option></select></label>
      <label class="f">Целевой вес, кг<input name="target_weight" type="text" inputmode="decimal" autocomplete="off" value="${p.target_weight ?? ""}"></label></div>
      <h3>Обхваты сейчас, см</h3><p class="small muted" style="margin-top:0">Сохранятся как замер за сегодня. Дальше их удобно обновлять на вкладке «Тело».</p>
      <div class="grid3"><label class="f">Талия<input name="cur_waist" type="text" inputmode="decimal" autocomplete="off"></label>
      <label class="f">Бёдра<input name="cur_hips" type="text" inputmode="decimal" autocomplete="off"></label>
      <label class="f">Грудь<input name="cur_chest" type="text" inputmode="decimal" autocomplete="off"></label></div>
      <div class="grid2"><label class="f">Цель по талии, см<input name="goal_waist" type="text" inputmode="decimal" autocomplete="off" value="${ov.goal_waist ?? ""}"></label>
      <label class="f">Цель по бёдрам, см<input name="goal_hips" type="text" inputmode="decimal" autocomplete="off" value="${ov.goal_hips ?? ""}"></label></div>
      <label class="f">Темп, кг в неделю<select name="weekly_rate">${[0.25, 0.5, 0.75, 1].map((v) => `<option ${Number(p.weekly_rate ?? 0.5) === v ? "selected" : ""}>${v}</option>`).join("")}</select></label>
      ${first ? "" : `<h3>Нормы в день</h3><p class="small muted" style="margin-top:0">Пустое поле — считается автоматически (в скобках). Записанные тренировки добавляются к калориям дня.${auto.weightEstimated ? " Вес не указан, поэтому расчёт приблизительный: по среднему весу для вашего роста." : ""}</p>
      <div class="grid2">${FIELDS.map(([k, l]) => `<label class="f">${l} (${auto[k]})<input name="ov_${k}" type="text" inputmode="decimal" autocomplete="off" value="${ov[k] ?? ""}"></label>`).join("")}</div>`}
      <div class="row">${first ? "" : `<button type="button" id="cancel">Отмена</button>`}<span class="grow"></span><button class="primary">Сохранить</button></div>
    </form>`;
  if (!first) $("#cancel").onclick = () => { $("#tabs").hidden = false; go("base"); };
  const lastG = {};
  S.sb.from("measurements").select("day,waist,hips,chest").order("day", { ascending: false }).limit(60).then(({ data }) => {
    for (const k of ["waist", "hips", "chest"]) {
      const m = (data || []).find((x) => x[k] != null);
      if (m) { lastG[k] = Number(m[k]); const inp = $("#pf")?.["cur_" + k]; if (inp && !inp.value) inp.value = m[k]; }
    }
  });
  $("#pf").onsubmit = async (ev) => {
    ev.preventDefault();
    const f = ev.target;
    const row = { id: S.user.id, name: f.name.value.trim(), sex: f.sex.value, birth_year: Number(f.birth_year.value), height_cm: Number(f.height_cm.value),
      activity: Number(f.activity.value), goal: f.goal.value, target_weight: Number(f.target_weight.value) || null, weekly_rate: Number(f.weekly_rate.value), overrides: {} };
    if (!first) for (const [k] of FIELDS) if (Number(f["ov_" + k].value) > 0) row.overrides[k] = Number(f["ov_" + k].value);
    for (const k of ["goal_waist", "goal_hips"]) if (Number(f[k].value) > 0) row.overrides[k] = Number(f[k].value);
    const w = Number(f.weight.value), m = { user_id: S.user.id, day: N.isoDay() };
    if (w && w !== Number(S.weight)) m.weight = w;
    for (const k of ["waist", "hips", "chest"]) { const v = Number(f["cur_" + k].value); if (v > 0 && v !== lastG[k]) m[k] = v; }
    if (Object.keys(m).length > 2) {
      await q(S.sb.from("measurements").upsert(m, { onConflict: "user_id,day" }));
      if (m.weight) S.weight = w;
    }
    row.targets = N.computeTargets(row, S.weight);
    await q(S.sb.from("profiles").upsert(row));
    S.profile = row; S.targets = row.targets;
    $("#tabs").hidden = false;
    toast("Сохранено");
    go(first ? "today" : "base");
  };
}

// ---------- Обновление приложения ----------
// Сравниваем версию загруженного кода с version.json на сайте; если вышла новая — показываем полоску.
async function checkUpdate() {
  try {
    const r = await fetch("version.json?t=" + Date.now(), { cache: "no-store" });
    const { version } = await r.json();
    if (version && version !== APP_VERSION) showUpdateBar(version);
  } catch {}
}
function showUpdateBar(version) {
  if ($("#upd")) return;
  const bar = document.createElement("div");
  bar.id = "upd";
  bar.innerHTML = `<span class="grow">Вышло обновление</span><button id="updGo">Обновить</button>`;
  app.before(bar); // в самом верху, над заголовком
  window.scrollTo(0, 0);
  $("#updGo").onclick = async () => {
    if ($("#modal").open && !confirm("Открытая форма не сохранена и закроется. Обновить?")) return;
    $("#updGo").disabled = true; $("#updGo").textContent = weeklyBusy ? "Дождусь итогов недели…" : "Обновляю…";
    if (weeklyBusy) await Promise.race([weeklyBusy, sleep(45000)]);
    // обновить файлы в кэше браузера, затем перезапустить; текст в поле ввода сохранён
    await Promise.all(["./", "index.html", "js/app.js", "js/nutrition.js", "css/style.css", "config.js", "manifest.json"]
      .map((u) => fetch(u, { cache: "reload" }).catch(() => {})));
    // новый адрес страницы: iPhone не сможет отдать старую index.html из кэша
    location.replace(location.pathname + "?v=" + encodeURIComponent(version) + location.hash);
  };
}
setInterval(checkUpdate, 15 * 60 * 1000);
setTimeout(checkUpdate, 3000);

// Вернулись в приложение: новый день и свежие данные (второй человек мог добавить продукты)
let wasToday = true;
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") { wasToday = S.day === N.isoDay(); return; }
  checkUpdate();
  if (!S.user || !S.targets) return;
  if (wasToday) S.day = N.isoDay();
  refreshFoods().catch(() => {});
  if (S.tab === "today" && !document.activeElement?.closest?.("#rows")) renderToday();
});

boot().catch((e) => { console.error(e); app.innerHTML = `<div class="card"><p class="bad">Не удалось загрузиться: ${esc(e.message || e)}</p><button class="wide" onclick="localStorage.removeItem('sbUrl');localStorage.removeItem('sbKey');location.reload()">Ввести адрес базы заново</button></div>`; });

// Дробные числа: на iPhone с польской или русской раскладкой разделитель — запятая. Поля текстовые
// с цифровой клавиатурой; запятую сразу меняем на точку, лишнее (буквы, второй разделитель) убираем.
document.addEventListener("input", (e) => {
  const el = e.target;
  if (!(el instanceof HTMLInputElement) || el.inputMode !== "decimal") return;
  const v = el.value.replace(/,/g, ".").replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1");
  if (v !== el.value) { const pos = el.selectionStart; el.value = v; try { el.setSelectionRange(pos, pos); } catch {} }
}, true);

// Сторож загрузки: если экран дольше 15 секунд показывает «Загрузка…», предлагаем перезапустить
let loadingSince = 0;
setInterval(() => {
  const el = document.getElementById("app");
  const stuck = el && el.children.length === 1 && /^Загрузка…$/.test(el.textContent.trim());
  if (!stuck) { loadingSince = 0; return; }
  if (!loadingSince) { loadingSince = Date.now(); return; }
  if (Date.now() - loadingSince < 15000) return;
  loadingSince = 0;
  el.innerHTML = `<section class="card center"><p style="margin:0 0 12px">Не получается загрузить данные. Похоже, пропала связь.</p><button class="primary wide" id="reloadApp">Повторить</button></section>`;
  document.getElementById("reloadApp").onclick = () => location.reload();
}, 2000);
