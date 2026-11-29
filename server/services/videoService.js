// server/services/videoService.js
const fs = require('fs');
const path = require('path');
const { connectDB } = require('../db');
const { Readable } = require('stream');

const STORAGE_DIR = path.join(__dirname, '..', 'storage', 'videos');
if (!fs.existsSync(STORAGE_DIR)) {
  fs.mkdirSync(STORAGE_DIR, { recursive: true });
}

// 👈 Берем порт из .env сервера (по умолчанию 3001)
const PORT = process.env.PORT || 3001; 
// 👈 Стучимся на localhost, так как этот код выполняется на том же сервере
const LOCAL_API = `http://127.0.0.1:${PORT}`; 

/**
 * Скачивает видеофайл с Яндекс.Диска через наш внутренний прокси.
 * 
 * Зачем нужна: чтобы не грузить видео целиком в память сервера (что убьет сервер на больших файлах),
 * мы стримим его напрямую на диск. Браузер потом получает файл через эндпоинт /api/video/stream/:id,
 * который поддерживает Range Requests (перемотку).
 * 
 * Если файл уже есть в кэше (в папке storage/videos), функция не скачивает его повторно.
 */
const downloadVideo = async (mediaId, yadiskUrl) => {
  const fileName = `${mediaId}.mp4`;
  const filePath = path.join(STORAGE_DIR, fileName);

  if (fs.existsSync(filePath)) {
    console.log(`[VIDEO] Файл ${fileName} уже есть в кэше (пропускаем скачивание).`);
    return fileName;
  }

  console.log(`[VIDEO] ⏱️ Начало скачивания ${mediaId} через прокси...`);
  const startTime = Date.now();
  
  try {
    const proxyUrl = `${LOCAL_API}/api/curl-proxy-file?url=${encodeURIComponent(yadiskUrl)}&size=L`;
    const response = await fetch(proxyUrl); 
    if (!response.ok) throw new Error(`Ошибка прокси: HTTP ${response.status}`);

    const fileStream = fs.createWriteStream(filePath);
    
    await new Promise((resolve, reject) => {
      if (response.body && typeof response.body.getReader === 'function') {
        Readable.fromWeb(response.body).pipe(fileStream);
      } else {
        response.body.pipe(fileStream);
      }
      fileStream.on('finish', resolve);
      fileStream.on('error', reject);
    });

    const endTime = Date.now();
    const durationSec = ((endTime - startTime) / 1000).toFixed(2);
    
    console.log(`[VIDEO] ✅ Скачано за ${durationSec} сек. Файл: ${fileName}.`);
    
    const client = await connectDB();
    await client.query('UPDATE videoseminar_media SET local_filename = $1 WHERE id = $2', [fileName, mediaId]);
    
    return fileName;
  } catch (error) {
    console.error('[VIDEO ERROR] Ошибка скачивания через прокси:', error.message);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    throw error;
  }
};

// streamVideo оставляем без изменений (он у нас уже правильный, с Range Requests)
const streamVideo = (req, res, filePath) => {
  if (!fs.existsSync(filePath)) {
    console.error(`[VIDEO STREAM] Файл не найден: ${filePath}`);
    return res.status(404).json({ success: false, error: 'Файл не найден' });
  }

  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;

  // 👈 Логируем запрос
  console.log(`[VIDEO STREAM] ⏱️ Запрос: Range: ${range || 'нет'}, Размер файла: ${(fileSize / 1024 / 1024).toFixed(2)} MB`);

  if (range) {
    const parts = range.replace(/bytes=/, "").split("-");
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
    
    if (start >= fileSize) {
      return res.status(416).send('Requested range not satisfiable');
    }

    const chunksize = (end - start) + 1;
    const file = fs.createReadStream(filePath, { start, end });
    
    const head = {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunksize,
      'Content-Type': 'video/mp4',
    };
    
    res.writeHead(206, head);
    file.pipe(res);
  } else {
    const head = {
      'Content-Length': fileSize,
      'Content-Type': 'video/mp4',
    };
    res.writeHead(200, head);
    fs.createReadStream(filePath).pipe(res);
  }
};

module.exports = { downloadVideo, streamVideo, STORAGE_DIR };