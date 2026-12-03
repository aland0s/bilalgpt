/**
 * Единая точка настройки проекта.
 * Всё, что хочется покрутить руками, живёт здесь.
 */
export const CONFIG = {
  face: {
    mode: 'video',                 // 'video' | 'lottie'

    // --- Режим «idle + spit» (рекомендуется) ---
    // idleSrc — анимация покоя, крутится ВСЕГДА в цикле.
    // spitSrc — анимация плевка, играет ОДИН РАЗ по триггеру поверх idle.
    // Задай оба — получишь idle + spit.
    // Задай только spitSrc — будет старое поведение: видео на паузе, играет по триггеру.
    // Задай только idleSrc — idle крутится, но по триггеру ничего не играет.
    idleSrc: 'assets/face-idle.mp4',                 // например: 'assets/face-idle.mp4' (или .json для lottie)
    spitSrc: 'assets/face-spit.mp4',                 // например: 'assets/face-spit.mp4' (или .json для lottie)

    // --- Устаревший режим «одно видео» (fallback) ---
    // Используется, если idleSrc и spitSrc не заданы.
    // Одно видео на паузе на первом кадре; при триггере играет один раз.
    src: 'assets/face-idle.mp4',

    width: 360,                    // подсказка для вёрстки (реально управляет CSS)
    height: 360,
  },

  mouth: {
    xPercent: 50,                  // координата рта в % от контейнера лица
    yPercent: 35,
    qrSpawnTimeMs: 700,            // через сколько мс после старта анимации рот открыт
  },

  audio: {
    spit: 'assets/spit.mp3',
    volume: 0.8,
  },

  worker: {
    url: 'https://qr-bilal-proxy.a3cfiz.workers.dev',
    timeoutMs: 30000,
  },

  // --- Тестовый режим: не тратим токены LLM ---
  test: {
    enabled: true,
    // Если промпт (без учёта регистра и пробелов по краям) совпадает
    // с одним из этих значений — запрос к воркеру НЕ отправляется,
    // QR спавнится мгновенно с ответом ниже.
    prompts: ['тест', 'test', 'тест!', 'test!'],
    answer: 'Это тестовый QR-код. Сканируй на здоровье!',
  },

  limits: {
    maxQrChars: 250,
    maxQrOnScreen: 50,
    maxPromptChars: 500,
  },

  physics: {
    gravity: 1.2,
    spitVelocity: { x: -2, y: -12 },   // начальный импульс плевка (px/шаг)
    friction: 0.4,
    restitution: 0.35,
    qrSize: 150,
  },
};
