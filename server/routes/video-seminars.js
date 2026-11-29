// server/routes/video-seminars.js
const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const { connectDB } = require('../db');
const { downloadVideo, streamVideo, STORAGE_DIR } = require('../services/videoService');
const { requireAuth, requireRole } = require('../middleware/auth');

// ==================== СТРИМИНГ ВИДЕО ====================
router.get('/stream/:mediaId', async (req, res) => {
  const { mediaId } = req.params;
  const client = await connectDB();

  try {
    const result = await client.query('SELECT yadisk_url, local_filename FROM videoseminar_media WHERE id = $1', [mediaId]);
    if (result.rowCount === 0) return res.status(404).json({ error: 'Видео не найдено' });

    let fileName = result.rows[0].local_filename;

    if (!fileName || !fs.existsSync(path.join(STORAGE_DIR, fileName))) {
      fileName = await downloadVideo(mediaId, result.rows[0].yadisk_url);
    }

    streamVideo(req, res, path.join(STORAGE_DIR, fileName));
  } catch (error) {
    console.error('[ERROR] GET /api/video/stream:', error.message);
    res.status(500).json({ error: 'Ошибка загрузки видео' });
  }
});

// ==================== СЕМИНАРЫ (CRUD) ====================

// GET /api/video/seminars — список всех семинаров
router.get('/seminars', async (req, res) => {
  const client = await connectDB();
  try {
    const result = await client.query('SELECT * FROM videoseminar_seminars ORDER BY created_at DESC');
    res.json({ success: true, data: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/video/seminars — создать семинар
router.post('/seminars', requireAuth, async (req, res) => {
  const { title, description } = req.body;
  if (!title) return res.status(400).json({ success: false, error: 'Название обязательно' });
  
  const client = await connectDB();
  try {
    const result = await client.query(
      'INSERT INTO videoseminar_seminars (title, description) VALUES ($1, $2) RETURNING *',
      [title, description || '']
    );
    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// DELETE /api/video/seminars/:id — удалить семинар
router.delete('/seminars/:id', requireAuth, async (req, res) => {
  const client = await connectDB();
  try {
    await client.query('DELETE FROM videoseminar_seminars WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});


// PUT /api/video/seminars/:id — обновить семинар
router.put('/seminars/:id', requireAuth, async (req, res) => {
  const { title, description } = req.body;
  const client = await connectDB();
  try {
    const result = await client.query(
      'UPDATE videoseminar_seminars SET title = $1, description = $2 WHERE id = $3 RETURNING *',
      [title, description || '', req.params.id]
    );
    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ==================== РАЗДЕЛЫ (CRUD) ====================

// GET /api/video/seminars/:seminarId/sections — разделы семинара
router.get('/seminars/:seminarId/sections', async (req, res) => {
  const client = await connectDB();
  try {
    const result = await client.query(
      'SELECT * FROM videoseminar_sections WHERE seminar_id = $1 ORDER BY order_index ASC, created_at ASC',
      [req.params.seminarId]
    );
    res.json({ success: true, data: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/video/seminars/:seminarId/sections — создать раздел
router.post('/seminars/:seminarId/sections', requireAuth, async (req, res) => {
  const { title, order_index } = req.body;
  if (!title) return res.status(400).json({ success: false, error: 'Название обязательно' });

  const client = await connectDB();
  try {
    const result = await client.query(
      'INSERT INTO videoseminar_sections (seminar_id, title, order_index) VALUES ($1, $2, $3) RETURNING *',
      [req.params.seminarId, title, order_index || 0]
    );
    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// DELETE /api/video/sections/:id — удалить раздел
router.delete('/sections/:id', requireAuth, async (req, res) => {
  const client = await connectDB();
  try {
    await client.query('DELETE FROM videoseminar_sections WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// PUT /api/video/sections/:id — обновить раздел
router.put('/sections/:id', requireAuth, async (req, res) => {
  const { title } = req.body;
  const client = await connectDB();
  try {
    const result = await client.query(
      'UPDATE videoseminar_sections SET title = $1 WHERE id = $2 RETURNING *',
      [title, req.params.id]
    );
    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ==================== КАРТОЧКИ (CRUD) ====================

// GET /api/video/sections/:sectionId/cards — карточки раздела (с медиа)
router.get('/sections/:sectionId/cards', async (req, res) => {
  const client = await connectDB();
  try {
    // Получаем карточки
    const cardsRes = await client.query(
      'SELECT * FROM videoseminar_cards WHERE section_id = $1 ORDER BY order_index ASC, created_at ASC',
      [req.params.sectionId]
    );
    
    // Для каждой карточки подтягиваем медиа
    const cards = cardsRes.rows;
    for (const card of cards) {
      const mediaRes = await client.query(
        'SELECT * FROM videoseminar_media WHERE card_id = $1 ORDER BY order_index ASC',
        [card.id]
      );
      card.media = mediaRes.rows;
    }

    res.json({ success: true, data: cards });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/video/sections/:sectionId/cards — создать карточку
router.post('/sections/:sectionId/cards', requireAuth, async (req, res) => {
  const { title, description, order_index } = req.body;
  if (!title) return res.status(400).json({ success: false, error: 'Заголовок обязателен' });

  const client = await connectDB();
  try {
    const result = await client.query(
      'INSERT INTO videoseminar_cards (section_id, title, description, order_index) VALUES ($1, $2, $3, $4) RETURNING *',
      [req.params.sectionId, title, description || '', order_index || 0]
    );
    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// DELETE /api/video/cards/:id — удалить карточку
router.delete('/cards/:id', requireAuth, async (req, res) => {
  const client = await connectDB();
  try {
    await client.query('DELETE FROM videoseminar_cards WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// PUT /api/video/cards/:id — обновить карточку
router.put('/cards/:id', requireAuth, async (req, res) => {
  const { title, description } = req.body;
  const client = await connectDB();
  try {
    const result = await client.query(
      'UPDATE videoseminar_cards SET title = $1, description = $2 WHERE id = $3 RETURNING *',
      [title, description || '', req.params.id]
    );
    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ==================== МЕДИА (CRUD) ====================

// POST /api/video/cards/:cardId/media — добавить медиа к карточке
router.post('/cards/:cardId/media', requireAuth, async (req, res) => {
  const { media_type, yadisk_url, caption, is_main, start_time, end_time } = req.body;
  if (!yadisk_url || !media_type) return res.status(400).json({ success: false, error: 'URL и тип обязательны' });

  const client = await connectDB();
  try {
    // Если это главное фото, сбрасываем флаг is_main у остальных
    if (is_main && media_type === 'image') {
      await client.query('UPDATE videoseminar_media SET is_main = false WHERE card_id = $1', [req.params.cardId]);
    }

    const result = await client.query(
      `INSERT INTO videoseminar_media 
       (card_id, media_type, yadisk_url, caption, is_main, start_time, end_time) 
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [req.params.cardId, media_type, yadisk_url, caption || '', is_main || false, start_time || null, end_time || null]
    );
    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// DELETE /api/video/media/:id — удалить медиа
router.delete('/media/:id', requireAuth, async (req, res) => {
  const client = await connectDB();
  try {
    // Получаем имя файла, чтобы удалить его с диска (если это видео)
    const mediaRes = await client.query('SELECT local_filename FROM videoseminar_media WHERE id = $1', [req.params.id]);
    
    await client.query('DELETE FROM videoseminar_media WHERE id = $1', [req.params.id]);
    
    // Если это было видео и оно скачано, удаляем файл с диска
    if (mediaRes.rows[0]?.local_filename) {
      const filePath = path.join(STORAGE_DIR, mediaRes.rows[0].local_filename);
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    }

    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;