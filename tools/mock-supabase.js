// Мини-заглушка supabase-js для проверки интерфейса без сервера (tools/test-ui.mjs).
const DB = JSON.parse(localStorage.getItem("mockdb") || "null") || { foods: [], profiles: [], entries: [], measurements: [], activities: [], weekly_reviews: [], seq: 1 };
DB.weekly_reviews ||= [];
const save = () => localStorage.setItem("mockdb", JSON.stringify(DB));
const UID = "u1";

class Q {
  constructor(t) { this.t = t; this.f = []; this.op = "select"; this.ord = null; this.lim = null; this.rng = null; this.one = false; }
  select() { return this; }
  eq(c, v) { this.f.push((r) => String(r[c]) === String(v)); return this; }
  gte(c, v) { this.f.push((r) => r[c] >= v); return this; }
  in(c, vs) { this.f.push((r) => vs.map(String).includes(String(r[c]))); return this; }
  lte(c, v) { this.f.push((r) => r[c] <= v); return this; }
  not(c) { this.f.push((r) => r[c] != null); return this; }
  order(c, o = {}) { this.ord = [c, o.ascending !== false]; return this; }
  limit(n) { this.lim = n; return this; }
  range(a, b) { this.rng = [a, b]; return this; }
  maybeSingle() { this.one = true; return this; }
  single() { this.one = true; return this; }
  insert(rows) { this.op = "insert"; this.rows = [].concat(rows); return this; }
  update(v) { this.op = "update"; this.val = v; return this; }
  delete() { this.op = "delete"; return this; }
  upsert(row, o = {}) { this.op = "upsert"; this.rows = [].concat(row); this.conf = (o.onConflict || "id").split(","); return this; }
  then(res, rej) { try { res(this.run()); } catch (e) { rej(e); } }
  run() {
    const T = DB[this.t];
    const own = (r) => this.t === "foods" || this.t === "profiles" || r.user_id === UID;
    if (this.op === "insert") { const out = []; for (const r of this.rows) { const x = { id: DB.seq++, user_id: UID, created_at: new Date().toISOString(), ...r }; T.push(x); out.push(x); } save(); return { data: this.one ? out[0] : out, error: null }; }
    if (this.op === "upsert") {
      for (const r of this.rows) {
        const x = { user_id: UID, ...r };
        const i = T.findIndex((o) => this.conf.every((c) => String(o[c]) === String(x[c])));
        if (i >= 0) T[i] = { ...T[i], ...x }; else T.push({ id: x.id ?? DB.seq++, ...x });
        this.last = T[i >= 0 ? i : T.length - 1];
      }
      save(); return { data: this.one ? this.last : null, error: null };
    }
    let rows = T.filter((r) => own(r) && this.f.every((f) => f(r)));
    if (this.op === "update") { rows.forEach((r) => Object.assign(r, this.val)); save(); return { data: null, error: null }; }
    if (this.op === "delete") { DB[this.t] = T.filter((r) => !rows.includes(r)); save(); return { data: null, error: null }; }
    if (this.ord) { const [c, asc] = this.ord; rows = [...rows].sort((a, b) => (a[c] > b[c] ? 1 : a[c] < b[c] ? -1 : 0) * (asc ? 1 : -1)); }
    if (this.rng) rows = rows.slice(this.rng[0], this.rng[1] + 1);
    if (this.lim) rows = rows.slice(0, this.lim);
    rows = JSON.parse(JSON.stringify(rows));
    return { data: this.one ? rows[0] || null : rows, error: null };
  }
}
export function createClient() {
  return {
    from: (t) => new Q(t),
    functions: { invoke: async (name) => name === "weekly-review" ? ({ data: { title: "Ровная неделя", wins: ["Белок в норме 5 дней из 7"], gaps: ["Клетчатки в среднем 18 г из 31: добавь чечевицу или овощи"], focus: "Добрать клетчатку до 25 г в день." }, error: null }) : name === "food-search" ? ({ data: { found: true, name: "Голубцы ленивые", basis: "100g", kcal: 150, protein: 9, fat: 8, carbs: 11, fiber: 1.5, satfat: 3, chol: 30, kcal_min: 120, kcal_max: 190, note: "Среднее по 3 рецептам со свининой.", sources: [{ title: "Пример", url: "https://example.org/a" }] }, error: null }) : ({ data: { found: true, name: "Йогурт тест", basis: "portion", portion_g: 150, kcal: 120, protein: 9, fat: 3, carbs: 14, fiber: null, satfat: 2, chol: null, note: "Холестерин не указан" }, error: null }) },
    auth: {
      getSession: async () => ({ data: { session: localStorage.getItem("mockauth") ? { user: { id: UID } } : null } }),
      signInWithPassword: async () => { localStorage.setItem("mockauth", "1"); return { error: null }; },
      signOut: async () => localStorage.removeItem("mockauth"),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      resetPasswordForEmail: async () => ({ error: null }),
      updateUser: async () => ({ error: null }),
    },
  };
}
export function seed(foods) { if (!DB.foods.length) { DB.foods = foods.map((f, i) => ({ id: 1000 + i, ...f })); save(); } }
