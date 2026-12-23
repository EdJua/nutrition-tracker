// «Итоги недели»: короткий дружелюбный разбор питания за прошлую неделю. Supabase Edge Function «weekly-review».
// Приложение само считает сводку (суммы по дням, нормы, источники, вес и обхваты) и присылает её сюда; функция
// ничего не читает из базы и ничего не хранит. Секрет ANTHROPIC_API_KEY — тот же, что у label-scan.
// Модель: CLAUDE_MODEL или Claude Haiku 5.5. Один разбор — доли цента.
import Anthropic from "npm:@anthropic-ai/sdk";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

// verify_jwt пропускает и публичный anon-ключ старого формата, поэтому проверяем, что вызывает вошедший пользователь
function isSignedIn(req: Request): boolean {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const part = token.split(".")[1];
  if (!part) return false;
  try {
    const payload = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/")));
    return payload.role === "authenticated" && typeof payload.sub === "string" && payload.sub.length > 0;
  } catch {
    return false;
  }
}

const SYSTEM = `Ты — спокойный и доброжелательный помощник в личном дневнике питания. Раз в неделю ты пишешь человеку короткий разбор прошедшей недели по сводке из приложения.
Пиши по-русски, на «ты», тепло, без восклицательной бодрости, без осуждения и без медицинских обещаний и диагнозов. Опирайся только на цифры из сводки, ничего не выдумывай.
Если дней с записями мало, мягко скажи, что выводы приблизительные.
Ответ — только один JSON-объект без markdown:
{"title": "короткий заголовок недели, до 6 слов",
 "wins": ["2–3 конкретных успеха с цифрами"],
 "gaps": ["1–3 недобора или перебора с цифрами и простым советом, чем поправить, лучше из продуктов человека"],
 "focus": "одна главная цель на следующую неделю, одно предложение"}`;

function extractJson(text: string) {
  const start = text.indexOf("{"), end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(text.slice(start, end + 1)); } catch { return null; }
}
const strs = (v: unknown, n: number) => (Array.isArray(v) ? v.filter((x) => typeof x === "string").map((x) => x.slice(0, 300)).slice(0, n) : []);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (!isSignedIn(req)) return json({ error: "Нужно войти в аккаунт" }, 401);
  try {
    const { summary } = await req.json();
    const text = JSON.stringify(summary ?? null);
    if (!summary || text.length > 12000) return json({ error: "Нет сводки за неделю" }, 400);

    const client = new Anthropic({ timeout: 25_000, maxRetries: 1 });
    const response = await client.messages.create({
      model: Deno.env.get("CLAUDE_MODEL") || "claude-haiku-5-5",
      max_tokens: 1500,
      system: SYSTEM,
      output_config: { effort: "low" },
      messages: [{ role: "user", content: `Сводка за неделю (JSON):\n${text}` }],
    });
    if (response.stop_reason !== "end_turn") return json({ error: "Разбор не получился, попробуйте позже." }, 422);
    const out = response.content.filter((b) => b.type === "text").map((b) => (b as Anthropic.TextBlock).text).join("\n");
    const data = extractJson(out);
    if (!data) return json({ error: "Не удалось разобрать ответ, попробуйте позже." }, 422);
    return json({
      title: String(data.title || "Итоги недели").slice(0, 80),
      wins: strs(data.wins, 3), gaps: strs(data.gaps, 3),
      focus: String(data.focus || "").slice(0, 300),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/timed? ?out|timeout/i.test(msg)) return json({ error: "Сервис отвечал слишком долго. Попробуйте позже." }, 504);
    return json({ error: "Ошибка: " + msg.slice(0, 200) }, 500);
  }
});
