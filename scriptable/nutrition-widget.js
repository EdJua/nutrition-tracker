// Variables used by Scriptable.
// icon-color: blue; icon-glyph: utensils;
//
// Виджет «Питание» для iPhone (приложение Scriptable).
// 1. Запустите скрипт один раз в самом Scriptable: он спросит адрес базы, ключ, email и пароль.
// 2. Добавьте на экран виджет Scriptable (малый, средний или большой) и выберите этот скрипт.
// Если на одном iPhone нужны виджеты двух людей, в поле Parameter виджета впишите имя
// (например «Сергей»), а при настройке скрипт спросит, для какого имени сохранить вход.
// Чтобы ввести данные заново, запустите скрипт в Scriptable и выберите «Настроить заново».

const NUTRIENTS = [
  { key: "kcal", label: "Калории", short: "Ккал", unit: "ккал", type: "range", color: "#257de0", dark: "#338ced" },
  { key: "protein", label: "Белки", short: "Б", unit: "г", type: "min", color: "#6a4ce2", dark: "#9887ef" },
  { key: "fat", label: "Жиры", short: "Ж", unit: "г", type: "range", color: "#f2a600", dark: "#d28e05" },
  { key: "carbs", label: "Углеводы", short: "У", unit: "г", type: "range", color: "#00b894", dark: "#00a888" },
  { key: "fiber", label: "Клетчатка", short: "Кл", unit: "г", type: "min", color: "#008a17", dark: "#0aac23" },
  { key: "satfat", label: "Насыщ. жиры", short: "НЖ", unit: "г", type: "max", color: "#f47230", dark: "#e76624" },
  { key: "chol", label: "Холестерин", short: "Хол", unit: "мг", type: "max", color: "#ee7fac", dark: "#e24d8b" },
];
const BG = Color.dynamic(new Color("#ffffff"), new Color("#1c1d21"));
const INK = Color.dynamic(new Color("#191919"), new Color("#efefef"));
const MUTED = Color.dynamic(new Color("#666a73"), new Color("#9c9fa6"));
const GOOD = Color.dynamic(new Color("#1e7b34"), new Color("#3fbf5a"));
const BAD = Color.dynamic(new Color("#d03b3c"), new Color("#eb6263"));
const dark = Device.isUsingDarkAppearance();
const TRACK = new Color(dark ? "#2c2e35" : "#e9ebf0");
const RED = new Color(dark ? "#eb6263" : "#d03b3c");

const who = (args.widgetParameter || "").trim();
const KEY = "nutri-widget" + (who ? ":" + who : "");

// ---------- Настройки ----------
async function ask(title, fields, msg) {
  const a = new Alert();
  a.title = title; if (msg) a.message = msg;
  for (const [ph, val, secure] of fields) secure ? a.addSecureTextField(ph, val || "") : a.addTextField(ph, val || "");
  a.addAction("Сохранить"); a.addCancelAction("Отмена");
  if ((await a.presentAlert()) === -1) return null;
  return fields.map((_, i) => a.textFieldValue(i).trim());
}

async function setup(prev = {}) {
  let key = KEY;
  if (!who) {
    const n = await ask("Чей это виджет?", [["Имя (можно пусто)", ""]], "Если на этом iPhone будут виджеты двух людей, впишите имя и такое же имя в поле Parameter виджета.");
    if (n === null) return null;
    if (n[0]) key = "nutri-widget:" + n[0];
  }
  const v = await ask("Подключение", [
    ["https://xxxx.supabase.co", prev.url], ["anon / publishable key", prev.key],
    ["email", prev.email], ["пароль", "", true], ["адрес сайта (для открытия по нажатию)", prev.app],
  ], "Те же данные, что и для входа в приложение.");
  if (!v) return null;
  const cfg = { url: v[0].replace(/\/$/, ""), key: v[1], email: v[2], password: v[3] || prev.password, app: v[4] };
  Keychain.set(key, JSON.stringify(cfg));
  return key === KEY ? cfg : null;
}

function loadCfg() {
  return Keychain.contains(KEY) ? JSON.parse(Keychain.get(KEY)) : null;
}

// ---------- Данные ----------
async function token(cfg) {
  const tk = KEY + ":token";
  if (Keychain.contains(tk)) {
    const t = JSON.parse(Keychain.get(tk));
    if (t.exp > Date.now() + 60000) return t.access;
  }
  const r = new Request(cfg.url + "/auth/v1/token?grant_type=password");
  r.method = "POST";
  r.headers = { apikey: cfg.key, "Content-Type": "application/json" };
  r.body = JSON.stringify({ email: cfg.email, password: cfg.password });
  const j = await r.loadJSON();
  if (!j.access_token) throw new Error(j.error_description || j.msg || "Не удалось войти");
  Keychain.set(tk, JSON.stringify({ access: j.access_token, exp: Date.now() + j.expires_in * 1000 }));
  return j.access_token;
}

function today() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

async function fetchSummary(cfg) {
  const r = new Request(cfg.url + "/rest/v1/rpc/day_summary");
  r.method = "POST";
  r.headers = { apikey: cfg.key, Authorization: "Bearer " + (await token(cfg)), "Content-Type": "application/json" };
  r.body = JSON.stringify({ d: today() });
  const j = await r.loadJSON();
  if (!j || !j.totals) throw new Error((j && j.message) || "Нет данных");
  return j;
}

const fm = FileManager.local();
const cachePath = fm.joinPath(fm.documentsDirectory(), KEY.replace(/[^\w-]/g, "_") + ".json");

// ---------- Рисование ----------
function state(n, eaten, target) {
  const pct = target ? eaten / target : 0;
  const diff = target - eaten;
  const f = (v) => (Math.abs(v) >= 10 ? Math.round(v) : Math.round(v * 10) / 10);
  let status;
  if (n.type === "max") status = pct > 1 ? "over" : "ok";
  else if (n.type === "min") status = pct >= 1 ? "good" : "under";
  else status = pct > 1.1 ? "over" : pct >= 0.9 ? "good" : "under";
  const note = diff >= 0 ? `осталось ${f(diff)}` : n.type === "min" ? `+${f(-diff)}` : `перебор ${f(-diff)}`;
  return { pct, status, note, eaten: f(eaten), target: f(target) };
}

function barImage(n, pct, w, h) {
  const dc = new DrawContext();
  dc.size = new Size(w, h); dc.opaque = false; dc.respectScreenScale = true;
  const r = h / 2;
  const path = (x, width) => { const p = new Path(); p.addRoundedRect(new Rect(x, 0, width, h), r, r); return p; };
  dc.addPath(path(0, w)); dc.setFillColor(TRACK); dc.fillPath();
  const col = new Color(dark ? n.dark : n.color);
  const over = pct > 1 && (n.type === "max" || (n.type === "range" && pct > 1.1));
  if (!over) {
    const fw = Math.max(pct > 0 ? h : 0, Math.min(pct, 1) * w);
    if (fw > 0) { dc.addPath(path(0, fw)); dc.setFillColor(col); dc.fillPath(); }
  } else {
    const split = w / pct;
    dc.addPath(path(0, w)); dc.setFillColor(RED); dc.fillPath();
    dc.addPath(path(0, split)); dc.setFillColor(col); dc.fillPath();
    dc.setFillColor(new Color(dark ? "#1c1d21" : "#ffffff", 0.35));
    for (let x = split + 3; x < w; x += 6) dc.fillRect(new Rect(x, 0, 2, h));
  }
  return dc.getImage();
}

function text(stack, s, size, opts = {}) {
  const t = stack.addText(String(s));
  t.font = opts.bold ? Font.semiboldRoundedSystemFont(size) : opts.mono ? Font.mediumMonospacedSystemFont(size) : Font.roundedSystemFont(size);
  t.textColor = opts.color || INK;
  t.lineLimit = 1;
  if (opts.scale) t.minimumScaleFactor = opts.scale;
  return t;
}

function statusColor(st) {
  return st.status === "over" ? BAD : st.status === "good" ? GOOD : MUTED;
}

function kcalBlock(stack, d, width, big, compact) {
  const n = NUTRIENTS[0];
  const target = d.targets.kcal + (d.burned || 0);
  const st = state(n, d.totals.kcal, target);
  const left = Math.round(target - d.totals.kcal);
  const top = stack.addStack(); top.layoutHorizontally(); top.bottomAlignContent();
  text(top, left >= 0 ? left : "+" + -left, big ? 34 : compact ? 24 : 28, { bold: true, color: left >= 0 ? INK : BAD, scale: 0.6 });
  top.addSpacer(4);
  const lab = top.addStack(); lab.layoutVertically();
  text(lab, left >= 0 ? "ккал осталось" : "ккал перебор", 11, { color: MUTED });
  lab.addSpacer(4);
  top.addSpacer();
  stack.addSpacer(4);
  stack.addImage(barImage(n, st.pct, width, big ? 12 : 10)).imageSize = new Size(width, big ? 12 : 10);
  if (compact) return;
  stack.addSpacer(3);
  const sub = stack.addStack();
  text(sub, `${Math.round(d.totals.kcal)} из ${Math.round(target)}`, 11, { color: MUTED });
  sub.addSpacer();
  text(sub, `${Math.round(st.pct * 100)}%`, 11, { color: statusColor(st) });
}

function miniBar(stack, n, d, width, detailed) {
  const st = state(n, d.totals[n.key] || 0, d.targets[n.key]);
  const row = stack.addStack(); row.layoutHorizontally(); row.centerAlignContent();
  text(row, detailed ? n.label : n.short, detailed ? 12 : 11, { color: detailed ? INK : MUTED });
  row.addSpacer();
  if (detailed) { text(row, `${st.eaten} / ${st.target} ${n.unit}`, 12, { color: MUTED }); row.addSpacer(6); }
  text(row, `${Math.round(st.pct * 100)}%`, detailed ? 12 : 11, { bold: true, color: statusColor(st) });
  stack.addSpacer(2);
  stack.addImage(barImage(n, st.pct, width, detailed ? 8 : 6)).imageSize = new Size(width, detailed ? 8 : 6);
  if (detailed) {
    stack.addSpacer(1);
    const s2 = stack.addStack(); s2.addSpacer();
    text(s2, st.note, 10, { color: statusColor(st) });
  }
}

function build(d, err) {
  const w = new ListWidget();
  w.backgroundColor = BG;
  const fam = config.widgetFamily || "medium";
  const cfg = loadCfg();
  if (cfg && cfg.app) w.url = cfg.app;
  w.refreshAfterDate = new Date(Date.now() + 10 * 60000);
  if (!d) {
    w.setPadding(14, 14, 14, 14);
    text(w, "Питание", 15, { bold: true });
    w.addSpacer(6);
    const t = w.addText(err || "Запустите скрипт в Scriptable, чтобы подключить базу.");
    t.font = Font.systemFont(12); t.textColor = MUTED;
    return w;
  }
  if (fam === "small") {
    w.setPadding(14, 14, 14, 14);
    kcalBlock(w, d, 130, false, true);
    w.addSpacer(8);
    for (const n of NUTRIENTS.slice(1, 4)) { miniBar(w, n, d, 130, false); w.addSpacer(3); }
  } else if (fam === "medium") {
    w.setPadding(14, 16, 14, 16);
    const row = w.addStack(); row.layoutHorizontally(); row.topAlignContent();
    const l = row.addStack(); l.layoutVertically(); l.size = new Size(128, 0);
    text(l, d.name || "Сегодня", 12, { color: MUTED });
    l.addSpacer(2);
    kcalBlock(l, d, 128, false);
    row.addSpacer(16);
    const r = row.addStack(); r.layoutVertically();
    const grid = r.addStack(); grid.layoutHorizontally();
    const c1 = grid.addStack(); c1.layoutVertically(); grid.addSpacer(10);
    const c2 = grid.addStack(); c2.layoutVertically();
    NUTRIENTS.slice(1).forEach((n, i) => { const c = i % 2 ? c2 : c1; miniBar(c, n, d, 78, false); c.addSpacer(5); });
  } else {
    w.setPadding(16, 18, 16, 18);
    const head = w.addStack();
    text(head, d.name || "Питание", 15, { bold: true });
    head.addSpacer();
    text(head, new Date().toLocaleDateString("ru-RU", { day: "numeric", month: "long" }), 13, { color: MUTED });
    w.addSpacer(8);
    kcalBlock(w, d, 290, true);
    w.addSpacer(10);
    for (const n of NUTRIENTS.slice(1)) { miniBar(w, n, d, 290, true); w.addSpacer(5); }
  }
  return w;
}

// ---------- Запуск ----------
let cfg = loadCfg(), closed = false;
if (config.runsInApp) {
  if (cfg) {
    const a = new Alert();
    a.title = "Виджет «Питание»";
    a.addAction("Показать виджет"); a.addAction("Настроить заново"); a.addCancelAction("Закрыть");
    const c = await a.presentSheet();
    if (c === 1) { cfg = await setup(cfg); if (Keychain.contains(KEY + ":token")) Keychain.remove(KEY + ":token"); }
    if (c === -1) closed = true;
  } else cfg = await setup();
}

let data = null, err = null;
if (cfg && !closed) {
  try {
    data = await fetchSummary(cfg);
    fm.writeString(cachePath, JSON.stringify({ day: today(), data }));
  } catch (e) {
    err = "Нет связи с базой: " + e.message;
    if (fm.fileExists(cachePath)) {
      const c = JSON.parse(fm.readString(cachePath));
      if (c.day === today()) data = c.data; // вчерашние цифры не показываем
    }
    if (Keychain.contains(KEY + ":token")) Keychain.remove(KEY + ":token");
  }
  if (data && !data.targets) { err = "Заполните параметры в приложении."; data = null; }
}
if (!closed) {
  const widget = build(data, err);
  if (config.runsInWidget) Script.setWidget(widget);
  else await widget.presentMedium();
}
Script.complete();
