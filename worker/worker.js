/**
 * Cloudflare Worker — прокси к Groq (OpenAI-совместимый API).
 * Принимает POST { prompt }, возвращает { text } (≤ 250 символов).
 *
 * Секреты/переменные окружения (Settings → Variables and Secrets):
 *   GROQ_API_KEY      — обязательно (Secret). Ключ из https://console.groq.com/keys
 *   GROQ_MODEL        — опционально (Text). По умолчанию llama-3.1-8b-instant.
 *   ALLOWED_ORIGIN    — опционально (Text). Origin твоего GitHub Pages
 *                       ('*' по умолчанию). Пример: https://user.github.io
 *
 * Groq-эндпоинт полностью совместим с OpenAI, поэтому заголовки
 * HTTP-Referer / X-Title, которые любит OpenRouter, здесь не нужны.
 */

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';

/** Актуальные бесплатные/дешёвые модели Groq на момент написания.
 *  Полный список: https://console.groq.com/docs/models
 *  Можешь переопределить через переменную GROQ_MODEL в Cloudflare. */
const DEFAULT_MODEL = 'llama-3.1-8b-instant';

const SYSTEM_PROMPT =
  'Ты — саркастичный ассистент. Отвечай по-русски, кратко, не более 200 символов, с юмором. Без markdown.';

const MAX_PROMPT_CHARS = 500;
const MAX_ANSWER_CHARS = 250;
const UPSTREAM_TIMEOUT_MS = 25000;

/* ---------- Вспомогательное ---------- */

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowed = env.ALLOWED_ORIGIN || '*';

  let allowOrigin = '*';
  if (allowed !== '*') {
    // Если ALLOWED_ORIGIN задан списком через запятую — проверяем вхождение.
    // Если одно значение — просто отдаём его (браузер сам отсеет чужих).
    const list = allowed.split(',').map((s) => s.trim()).filter(Boolean);
    allowOrigin = list.includes(origin) ? origin : list[0] || '*';
  }

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}

function jsonResponse(payload, status, headers) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

/** Обрезка до max символов с «…» на конце (корректно с эмодзи и суррогатами). */
function truncate(text, max) {
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  return chars.slice(0, max - 1).join('').trimEnd() + '…';
}

/* ---------- Обработчик ---------- */

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);

    // CORS preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    if (request.method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed' }, 405, cors);
    }

    // --- Валидация тела ---
    let body;
    try {
      body = await request.json();
    } catch (_) {
      return jsonResponse({ error: 'Invalid JSON' }, 400, cors);
    }

    const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt) {
      return jsonResponse({ error: 'prompt is required' }, 400, cors);
    }
    if (prompt.length > MAX_PROMPT_CHARS) {
      return jsonResponse({ error: 'prompt is too long' }, 400, cors);
    }

    // --- Конфигурация ---
    const apiKey = env.GROQ_API_KEY;
    if (!apiKey) {
      return jsonResponse({ error: 'Server is not configured' }, 500, cors);
    }

    const model = env.GROQ_MODEL || DEFAULT_MODEL;

    // --- Запрос к Groq ---
    try {
      const signal =
        typeof AbortSignal !== 'undefined' && AbortSignal.timeout
          ? AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
          : undefined;

      const upstream = await fetch(GROQ_URL, {
        method: 'POST',
        signal,
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          // Groq рекомендует явный Accept, но это опционально
          'Accept': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            { role: 'user', content: prompt },
          ],
          max_tokens: 300,
          temperature: 0.9,
        }),
      });

      if (!upstream.ok) {
        // Логируем детали для отладки в Cloudflare → Workers Logs.
        const details = await upstream.text();
        console.error('Groq error', upstream.status, details);

        // Немного более полезные тексты ошибок, чем просто «Upstream error».
        if (upstream.status === 401) {
          return jsonResponse(
            { error: 'Groq: неверный или отозванный API-ключ' },
            502,
            cors
          );
        }
        if (upstream.status === 429) {
          return jsonResponse(
            { error: 'Groq: превышен лимит запросов (rate limit). Попробуй позже' },
            502,
            cors
          );
        }
        if (upstream.status === 404 || upstream.status === 400) {
          return jsonResponse(
            { error: `Groq: модель "${model}" недоступна. Проверь GROQ_MODEL` },
            502,
            cors
          );
        }
        return jsonResponse({ error: 'Upstream error' }, 502, cors);
      }

      const data = await upstream.json();
      const raw = data?.choices?.[0]?.message?.content ?? '';

      const text = truncate(
        String(raw).replace(/\s+/g, ' ').trim(),
        MAX_ANSWER_CHARS
      );

      if (!text) {
        return jsonResponse({ error: 'Empty answer' }, 502, cors);
      }

      return jsonResponse({ text }, 200, cors);
    } catch (err) {
      console.error('Upstream request failed', err);

      // Таймаут fetch → AbortError
      if (err && (err.name === 'AbortError' || err.name === 'TimeoutError')) {
        return jsonResponse({ error: 'Groq не ответил за 25 секунд' }, 504, cors);
      }
      return jsonResponse({ error: 'Upstream request failed' }, 502, cors);
    }
  },
};