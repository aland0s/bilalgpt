# Cloudflare Worker — прокси к OpenRouter

Воркер прячет API-ключ OpenRouter и отдаёт фронтенду короткий `{ text }`.

## 1. Получи ключ OpenRouter

1. Зарегистрируйся на https://openrouter.ai
2. https://openrouter.ai/keys → **Create Key**
3. Скопируй ключ вида `sk-or-v1-...`

## 2. Вариант A — деплой через веб-панель Cloudflare (без CLI)

1. Зайди в https://dash.cloudflare.com → **Workers & Pages** → **Create** → **Worker**.
2. Назови воркер, например `qr-spit-proxy` → **Deploy**.
3. **Edit code** → удали шаблон и вставь целиком содержимое `worker.js` → **Deploy**.
4. Открой **Settings** → **Variables and Secrets**:
   - **Add** → тип **Secret**, имя `OPENROUTER_API_KEY`, значение — твой ключ.
   - (опционально) **Variable** `OPENROUTER_MODEL` = `meta-llama/llama-3.1-8b-instruct:free`
   - (опционально) **Variable** `ALLOWED_ORIGIN` = `https://ТВОЙ-НИК.github.io`
   - (опционально) **Variable** `SITE_URL` = `https://ТВОЙ-НИК.github.io/ИМЯ-РЕПО/`
5. Сохрани. URL воркера показан на странице воркера:
   `https://qr-spit-proxy.ТВОЙ-САБДОМЕН.workers.dev`
6. Впиши этот URL в `config.js` → `worker.url`.

## 3. Вариант B — деплой через wrangler

```bash
npm install -g wrangler
wrangler login