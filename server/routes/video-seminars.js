// server/routes/video-seminars.js
const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const { connectDB } = require('../db');
const { downloadVideo, streamVideo, STORAGE_DIR } = require('../services/videoService');

// GET /api/video/stream/:mediaId — отдача видео
router.get('/stream/:mediaId', async (req, res) => {
  const { mediaId } = req.params;
  const client = await connectDB();

  try {
    // 👈 Ищем в таблице videoseminar_media
    const result = await client.query('SELECT yadisk_url, local_filename FROM videoseminar_media WHERE id = $1', [mediaId]);
    if (result.rowCount === 0) return res.status(404).json({ error: 'Видео не найдено' });

    let fileName = result.rows[0].local_filename;

    // Если файла нет в БД или на диске — скачиваем
    if (!fileName || !fs.existsSync(path.join(STORAGE_DIR, fileName))) {
      fileName = await downloadVideo(mediaId, result.rows[0].yadisk_url);
    }

    // Отдаем файл
    streamVideo(req, res, path.join(STORAGE_DIR, fileName));
  } catch (error) {
    console.error('[ERROR] GET /api/video/stream:', error.message);
    res.status(500).json({ error: 'Ошибка загрузки видео' });
  }
});

module.exports = router;