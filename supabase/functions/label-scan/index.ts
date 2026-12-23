// Распознавание этикетки продукта по фото. Supabase Edge Function «label-scan».
// Секрет ANTHROPIC_API_KEY задаётся в Supabase: Edge Functions → Secrets.
// Модель можно сменить секретом CLAUDE_MODEL (по умолчанию самая дешёвая — Claude Haiku 5.5).
import Anthropic from "npm:@anthropic-ai/sdk";
import { jsonSchemaOutputFormat } from "npm:@anthropic-ai/sdk/helpers/json-schema";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const num = { type: ["number", "null"] } as const;
const schema = {
  type: "object",
  additionalProperties: false,
  required: ["found", "name", "basis", "portion_g", "kcal", "protein", "fat", "carbs", "fiber", "satfat", "chol", "note"],
  properties: {
    found: { type: "boolean", description: "true, если на фото видна таблица пищевой ценности" },
    name: { type: "string", description: "Короткое название продукта по-русски, с брендом, если он виден" },
    basis: { type: "string", enum: ["100g", "portion"], description: "На что указаны значения" },
    portion_g: { ...num, description: "Вес порции в граммах, если значения на порцию" },
    kcal: num, protein: num, fat: num, carbs: num, fiber: num, satfat: num,
    chol: { ...num, description: "Холестерин в мг" },
    note: { type: "string", description: "Что не удалось прочитать или что оценено, по-русски, коротко; пусто, если всё видно" },
  },
} as const;

const SYSTEM = `Ты читаешь фото упаковки продукта и переписываешь таблицу пищевой ценности.
Бери числа только с этикетки. Если значения есть и на 100 г, и на порцию, бери на 100 г.
Энергию бери в ккал, не в кДж. Углеводы — общие углеводы с этикетки. Если показателя нет на этикетке, ставь null.
Если на фото нет таблицы пищевой ценности, ставь found=false.`;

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

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  // verify_jwt пропускает и публичный anon-ключ старого формата, поэтому проверяем, что вызывает вошедший пользователь
  if (!isSignedIn(req)) return json({ error: "Нужно войти в аккаунт" }, 401);
  try {
    const body = await req.json();
    const image = body.image;
    const mediaType = body.mediaType || body.mime || "image/jpeg";
    if (typeof image !== "string" || image.length < 100) return json({ error: "Нет фото" }, 400);
    if (image.length > 6_000_000) return json({ error: "Фото слишком большое" }, 413);

    // не дольше ~30 с: приложение ждёт 45 с, функция Supabase живёт до 150 с
    const client = new Anthropic({ timeout: 25_000, maxRetries: 1 });
    const response = await client.messages.parse({
      model: Deno.env.get("CLAUDE_MODEL") || "claude-haiku-5-5",
      max_tokens: 4000,
      system: SYSTEM,
      output_config: { effort: "low", format: jsonSchemaOutputFormat(schema) },
      messages: [{
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: mediaType || "image/jpeg", data: image } },
          { type: "text", text: "Перепиши пищевую ценность с этой этикетки." },
        ],
      }],
    });
    if (response.stop_reason !== "end_turn" || !response.parsed_output) {
      return json({ error: "Не удалось прочитать этикетку (" + response.stop_reason + ")" }, 422);
    }
    return json(response.parsed_output);
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return json({ error: "Неверный ключ ANTHROPIC_API_KEY" }, 500);
    if (e instanceof Anthropic.RateLimitError) return json({ error: "Слишком много запросов, попробуйте через минуту" }, 429);
    if (e instanceof Anthropic.APIError) return json({ error: "Ошибка Claude API: " + e.message }, 502);
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
