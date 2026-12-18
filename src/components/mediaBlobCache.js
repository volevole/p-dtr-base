//src/components/mediaBlobCache.js
// Общий кэш blob-ссылок медиафайлов: public_url -> blobUrl.
// Живёт всю сессию приложения (до полной перезагрузки вкладки).
// Используется и MediaViewer, и RichText — файл не скачивается дважды.
const blobCache = new Map();
export default blobCache;
