// «Найти в сети»: усреднённая пищевая ценность блюда по названию. Supabase Edge Function «food-search».
// Секрет ANTHROPIC_API_KEY — тот же, что у label-scan. Модель: CLAUDE_MODEL или Claude Haiku 5.5.
// Цена одного поиска: не больше 2 веб-поисков ($10 за 1000) плюс токены Haiku — порядка 1–3 центов.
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

const SYSTEM = `Ты подбираешь пищевую ценность блюда или продукта по названию для дневника питания.
Найди в интернете 2–4 надёжных источника (таблицы калорийности, базы вроде USDA, рецепты с расчётом) и усредни значения НА 100 г готового продукта.
Ответ — только один JSON-объект без пояснений и без markdown:
{"found": true, "name": "короткое название по-русски", "kcal": число, "protein": число, "fat": число, "carbs": число,
 "fiber": число или null, "satfat": число или null, "chol": число или null (мг),
 "kcal_min": число, "kcal_max": число, "note": "коротко по-русски: что усреднено, допущения", "sources": [{"title": "...", "url": "https://..."}]}
Углеводы — общие. Если показатель нигде не найден, ставь null. Если не понял, что за блюдо, верни {"found": false, "note": "почему"}.`;

function extractJson(text: string) {
  const start = text.indexOf("{"), end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(text.slice(start, end + 1)); } catch { return null; }
}
const num = (v: unknown) => (typeof v === "number" && isFinite(v) ? Math.round(v * 10) / 10 : null);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (!isSignedIn(req)) return json({ error: "Нужно войти в аккаунт" }, 401);
  try {
    const { query } = await req.json();
    const q = typeof query === "string" ? query.trim().slice(0, 120) : "";
    if (q.length < 2) return json({ error: "Напишите название блюда" }, 400);

    const client = new Anthropic({ timeout: 40_000, maxRetries: 1 });
    const messages: Anthropic.MessageParam[] = [{ role: "user", content: `Блюдо: ${q}` }];
    let response: Anthropic.Message | null = null;
    for (let i = 0; i < 3; i++) { // долгий поиск может прийти с pause_turn — тогда продолжаем
      response = await client.messages.create({
        model: Deno.env.get("CLAUDE_MODEL") || "claude-haiku-5-5",
        max_tokens: 4000,
        system: SYSTEM,
        output_config: { effort: "low" },
        tools: [{ type: "web_search_20260318", name: "web_search", max_uses: 2 }],
        messages,
      });
      if (response.stop_reason !== "pause_turn") break;
      messages.push({ role: "assistant", content: response.content });
    }
    if (!response || response.stop_reason !== "end_turn") {
      return json({ error: "Поиск не завершился (" + (response?.stop_reason ?? "нет ответа") + "). Попробуйте ещё раз." }, 422);
    }
    const text = response.content.filter((b) => b.type === "text").map((b) => (b as Anthropic.TextBlock).text).join("\n");
    const data = extractJson(text);
    if (!data) return json({ error: "Не удалось разобрать ответ. Попробуйте уточнить название." }, 422);
    if (!data.found) return json({ found: false, note: String(data.note || "Ничего не нашлось") });
    const sources = Array.isArray(data.sources)
      ? data.sources.filter((s: { url?: unknown }) => typeof s?.url === "string" && /^https:\/\//.test(s.url as string)).slice(0, 4)
      : [];
    return json({
      found: true, name: String(data.name || q).slice(0, 80), basis: "100g",
      kcal: num(data.kcal), protein: num(data.protein), fat: num(data.fat), carbs: num(data.carbs),
      fiber: num(data.fiber), satfat: num(data.satfat), chol: num(data.chol),
      kcal_min: num(data.kcal_min), kcal_max: num(data.kcal_max),
      note: String(data.note || "").slice(0, 300), sources,
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return json({ error: "Неверный ключ ANTHROPIC_API_KEY" }, 500);
    if (e instanceof Anthropic.RateLimitError) return json({ error: "Слишком много запросов, попробуйте через минуту" }, 429);
    if (e instanceof Anthropic.APIConnectionTimeoutError) return json({ error: "Поиск занял слишком долго. Попробуйте ещё раз." }, 504);
    if (e instanceof Anthropic.APIError) return json({ error: "Ошибка Claude API: " + e.message }, 502);
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
