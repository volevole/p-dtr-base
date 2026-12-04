// server/services/videoService.js
const fs = require('fs');
const path = require('path');
const { connectDB } = require('../db');
const { Readable } = require('stream');

const STORAGE_DIR = path.join(__dirname, '..', 'storage', 'videos');
if (!fs.existsSync(STORAGE_DIR)) {
  fs.mkdirSync(STORAGE_DIR, { recursive: true });
}

const PORT = process.env.PORT || 3001;
const LOCAL_API = `http://127.0.0.1:${PORT}`;

// Content-Type по расширению — браузер играет формат, а не угадывает его
const CONTENT_TYPES = {
  '.mp4':  'video/mp4',
  '.webm': 'video/webm',
  '.mov':  'video/quicktime',
  '.avi':  'video/x-msvideo',
  '.mkv':  'video/x-matroska',
};

// Замок от гонки: несколько одновременных запросов на один файл
// не должны качать его параллельно в один и тот же путь.
const downloadInProgress = new Map(); // mediaFileId -> Promise<filePath>

/**
 * Гарантирует наличие видео в кэше. Возвращает локальный путь к файлу.
 */
const ensureVideoCached = async (mediaFileId) => {
  const client = await connectDB();
  const mediaRes = await client.query(
    'SELECT public_url, file_name FROM media_files WHERE id = $1',
    [mediaFileId]
  );
  await client.release?.();

  const row = mediaRes.rows[0];
  if (!row?.public_url) throw new Error(`Для медиа ${mediaFileId} нет public_url в media_files`);

  // Настоящее расширение из имени файла, с запасным вариантом .mp4
  const ext = path.extname(row.file_name || '').toLowerCase() || '.mp4';
  if (!CONTENT_TYPES[ext]) throw new Error(`Неподдерживаемый видеоформат: ${ext}`);

  const filePath = path.join(STORAGE_DIR, `${mediaFileId}${ext}`);

  if (fs.existsSync(filePath)) {
    return filePath;
  }

  // Уже качаем этот файл? Все остальные запросы просто дождутся того же Promise.
  // Проверка ВПЕРЕДИ удаления .part: иначе новый запрос сотрёт файл,
  // который прямо сейчас качается, и rename в конце упадёт с ENOENT
  if (downloadInProgress.has(mediaFileId)) {
    console.log(`[VIDEO] ⏳ ${mediaFileId}: скачивание уже идёт, ждём`);
    return downloadInProgress.get(mediaFileId);
  }

  // недокачанный остаток от сбойной загрузки не должен выдаваться за готовый файл
  const tempPath = `${filePath}.part`;
  if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);


  const task = (async () => {
    console.log(`[VIDEO] ⏱️ Кэш пуст, скачивание ${mediaFileId}${ext} через прокси...`);
    const startTime = Date.now();

    const yadiskUrl = row.public_url;

    const proxyUrl = `${LOCAL_API}/api/curl-proxy-file?url=${encodeURIComponent(yadiskUrl)}`;
    const response = await fetch(proxyUrl);
    if (!response.ok) throw new Error(`Ошибка прокси: HTTP ${response.status}`);

    const fileStream = fs.createWriteStream(tempPath);
    try {
      await new Promise((resolve, reject) => {
        if (response.body && typeof response.body.getReader === 'function') {
          Readable.fromWeb(response.body).pipe(fileStream);
        } else {
          response.body.pipe(fileStream);
        }
        fileStream.on('finish', resolve);
        fileStream.on('error', reject);
      });
      fs.renameSync(tempPath, filePath); // готовый файл появляется атомарно
    } catch (err) {
      try { if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath); } catch {}
      throw err;
    }

    const durationSec = ((Date.now() - startTime) / 1000).toFixed(2);
    console.log(`[VIDEO] ✅ Скачано за ${durationSec} сек. Файл: ${mediaFileId}${ext}.`);
    return filePath;
  })().finally(() => downloadInProgress.delete(mediaFileId));

  downloadInProgress.set(mediaFileId, task);
  return task;
};

/**
 * Отдаёт видеофайл со стримингом и поддержкой Range-запросов (перемотка).
 */
const streamVideo = (req, res, filePath) => {
  const stat = fs.statSync(filePath);
  // Касание mtime: время последнего просмотра файла кэша.
  // Чистка хранилища по нему находит файлы, которые давно не играли
  try {
    const now = new Date();
    fs.utimesSync(filePath, now, now);
  } catch { /* файл мог быть удалён параллельно — не критично */ }
  
  const fileSize = stat.size;
  const ext = path.extname(filePath).toLowerCase();
  const contentType = CONTENT_TYPES[ext] || 'video/mp4';
  const range = req.headers.range;

  if (range) {
    // Запрос куска файла: bytes=start-end — так работает перемотка
    const parts = range.replace(/bytes=/, '').split('-');
    let start, end;
    if (parts[0] === '') {
      // суффиксный запрос bytes=-N — последние N байт
      start = Math.max(0, fileSize - parseInt(parts[1], 10));
      end = fileSize - 1;
    } else {
      start = parseInt(parts[0], 10);
      end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
    }
    const chunkSize = end - start + 1;

    const stream = fs.createReadStream(filePath, { start, end });
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': contentType,
    });
    stream.pipe(res);
  } else {
    // Запрос целиком — фронт качает blob
    res.writeHead(200, {
      'Content-Length': fileSize,
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
    });
    fs.createReadStream(filePath).pipe(res);
  }
};

module.exports = { ensureVideoCached, streamVideo, STORAGE_DIR };
