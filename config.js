/**
 * Единая точка настройки проекта.
 * Всё, что хочется покрутить руками, живёт здесь.
 */
export const CONFIG = {
  face: {
    mode: 'video',              // 'video' | 'lottie'
    src: 'assets/face.mp4',     // для lottie — 'assets/face.json'
    width: 360,                 // подсказка для вёрстки (реально управляет CSS)
    height: 360,
  },

  mouth: {
    xPercent: 50,               // координата рта в % от контейнера лица
    yPercent: 35,
    qrSpawnTimeMs: 700,         // через сколько мс после старта анимации рот открыт
  },

  audio: {
    spit: 'assets/spit.mp3',
    volume: 0.8,
  },

  worker: {
    url: 'https://qr-bilal-proxy.a3cfiz.workers.dev',
    timeoutMs: 30000,
  },

  limits: {
    maxQrChars: 250,            // страховочная обрезка на клиенте
    maxQrOnScreen: 50,          // старые QR удаляются при превышении
    maxPromptChars: 500,
  },

  physics: {
    gravity: 1.2,
    spitVelocity: { x: -2, y: -12 },   // начальный импульс «выплёвывания» (px/шаг)
    friction: 0.4,
    restitution: 0.35,
    qrSize: 150,                      // размер QR в мире, px
  },
};
