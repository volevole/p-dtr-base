// server/routes/video-seminars.js
const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const { connectDB } = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { ensureVideoCached, streamVideo, STORAGE_DIR } = require('../services/videoService');

const THUMBS_DIR = path.join(__dirname, '..', 'storage', 'thumbs');
if (!fs.existsSync(THUMBS_DIR)) fs.mkdirSync(THUMBS_DIR, { recursive: true });

// Единый таймстемп для всех логов сервера
for (const level of ['log', 'warn', 'error']) {
  const orig = console[level].bind(console);
  console[level] = (...args) => orig(`[${new Date().toLocaleTimeString('ru-RU')}]`, ...args);
}


// GET /api/video/thumb/:fragmentId/:time — кадр видео (из кэша или генерация)
router.get('/thumb/:fragmentId/:time', async (req, res) => {
  const { fragmentId, time } = req.params;
  const thumbPath = path.join(THUMBS_DIR, `${fragmentId}_${time}.jpg`);

  if (fs.existsSync(thumbPath)) {
    return res.sendFile(thumbPath);
  }

  const client = await connectDB();
  try {
    const frag = await client.query(
      `SELECT f.media_file_id, m.public_url
       FROM videoseminar_video_fragments f
       JOIN media_files m ON m.id = f.media_file_id
       WHERE f.id = $1`,
      [fragmentId]
    );
    if (frag.rows.length === 0) return res.status(404).json({ success: false, error: 'Фрагмент не найден' });

    const { media_file_id: mediaFileId } = frag.rows[0];

    // !!! ТОЧКА ИНТЕГРАЦИИ: подставьте реальную функцию из videoService.js,
    // которая гарантирует наличие видео в кэше (скачивает с Я.Диска при отсутствии)
    // и возвращает локальный путь:
    const videoPath = await ensureVideoCached(frag.rows[0].media_file_id); 

    execFile('ffmpeg', [
      '-ss', String(time),
      '-i', videoPath,
      '-frames:v', '1',
      '-q:v', '2',
      thumbPath
    ], { timeout: 60000 }, (error) => {
      if (error) {
        console.error('[ERROR] thumb generation:', error.message);
        return res.status(500).json({ success: false, error: 'Не удалось извлечь кадр' });
      }
      res.sendFile(thumbPath);
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/video/poster/:mediaFileId/:time — кадр видео без привязки к фрагменту (постер для витрины).
// Из кэша или ленивая генерация ffmpeg; файл кэша: poster_<mediaId>_<time>.jpg
router.get('/poster/:mediaFileId/:time', async (req, res) => {
  const { mediaFileId, time } = req.params;
  const t = /^\d+(\.\d+)?$/.test(time) ? time : '0';
  const posterPath = path.join(THUMBS_DIR, `poster_${mediaFileId}_${t}.jpg`);

  if (fs.existsSync(posterPath)) {
    return res.sendFile(posterPath);
  }

  const client = await connectDB();
  try {
    const m = await client.query('SELECT id FROM media_files WHERE id = $1', [mediaFileId]);
    if (m.rows.length === 0) return res.status(404).json({ success: false, error: 'Файл не найден' });

    const videoPath = await ensureVideoCached(mediaFileId);

    execFile('ffmpeg', [
      '-ss', t,
      '-i', videoPath,
      '-frames:v', '1',
      '-q:v', '2',
      posterPath
    ], { timeout: 60000 }, (error) => {
      if (error) {
        console.error('[ERROR] poster generation:', error.message);
        return res.status(500).json({ success: false, error: 'Не удалось извлечь кадр' });
      }
      res.sendFile(posterPath);
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});


// ==================== СТРИМИНГ ВИДЕО ====================
router.get('/stream/:mediaFileId', async (req, res) => {
  console.log(`[VIDEO] 📺 Стрим-запрос: ${req.params.mediaFileId}, range: ${req.headers.range || 'нет'}`);
  try {
    const videoPath = await ensureVideoCached(req.params.mediaFileId);
    streamVideo(req, res, videoPath);
  } catch (error) {
    console.error('[ERROR] GET /api/video/stream:', error.message);
    console.error('[ERROR] GET /api/video/stream:', error.stack);
    res.status(500).json({ success: false, error: 'Ошибка загрузки видео' });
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
    await client.query('BEGIN');
    // Связи всех карточек всех разделов семинара — до каскадного удаления
    await client.query(
      `DELETE FROM entity_media
       WHERE entity_type = 'videocard'
         AND entity_id IN (
           SELECT id FROM videoseminar_cards
           WHERE section_id IN (SELECT id FROM videoseminar_sections WHERE seminar_id = $1)
         )`,
      [req.params.id]
    );
    await client.query('DELETE FROM videoseminar_seminars WHERE id = $1', [req.params.id]);
    await client.query('COMMIT');
    res.json({ success: true });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (e) { /* уже откатано */ }
    res.status(500).json({ success: false, error: error.message });
  }
});



// PUT /api/video/seminars/:id — обновить семинар.
// COALESCE: обновляются только переданные поля — правка названия не стирает описание и наоборот
router.put('/seminars/:id', requireAuth, async (req, res) => {
  const { title, description, is_public } = req.body;
  const client = await connectDB();
  try {
    const result = await client.query(
      `UPDATE videoseminar_seminars
       SET title = COALESCE($1, title),
           description = COALESCE($2, description),
           is_public = COALESCE($3, is_public)
       WHERE id = $4 RETURNING *`,
      [title ?? null, description ?? null, is_public ?? null, req.params.id]
    );
    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});


// ======== ФРАГМЕНТЫ ВИДЕО В КАРТОЧКАХ СЕМИНАРА ========

// GET /api/video/cards/:cardId/fragments — фрагменты карточки
router.get('/cards/:cardId/fragments', requireAuth, async (req, res) => {
  const client = await connectDB();
  try {
    const result = await client.query(
      'SELECT * FROM videoseminar_video_fragments WHERE card_id = $1',
      [req.params.cardId]
    );
    res.json({ success: true, data: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/video/cards/:cardId/fragments — создать новый фрагмент видео карточки
// (обновление существующих — через PUT /api/video/fragments/:id)
router.post('/cards/:cardId/fragments', requireAuth, async (req, res) => {
  const client = await connectDB();
  const { mediaFileId, start_time, end_time, thumbnail_time } = req.body;
  if (!mediaFileId) {
    return res.status(400).json({ success: false, error: 'mediaFileId is required' });
  }
  try {
    const result = await client.query(
      `INSERT INTO videoseminar_video_fragments (card_id, media_file_id, start_time, end_time, thumbnail_time)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [req.params.cardId, mediaFileId, start_time, end_time, thumbnail_time]
    );
    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});


// PUT /api/video/fragments/:id — обновить таймкоды
router.put('/fragments/:id', requireAuth, async (req, res) => {
  const client = await connectDB();
  const { start_time, end_time, thumbnail_time } = req.body;
  try {
    // Если thumbnail_time изменился — старый скрин устарел, удаляем (перегенерируется лениво)
    const prev = await client.query(
      'SELECT thumbnail_time FROM videoseminar_video_fragments WHERE id = $1',
      [req.params.id]
    );
    if (prev.rows[0] && prev.rows[0].thumbnail_time !== thumbnail_time && prev.rows[0].thumbnail_time != null) {
      const oldPath = path.join(__dirname, '..', 'storage', 'thumbs', `${req.params.id}_${prev.rows[0].thumbnail_time}.jpg`);
      if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
    }

    const result = await client.query(
      `UPDATE videoseminar_video_fragments
       SET start_time = $1, end_time = $2, thumbnail_time = $3
       WHERE id = $4 RETURNING *`,
      [start_time, end_time, thumbnail_time, req.params.id]
    );
    if (result.rowCount === 0) return res.status(404).json({ success: false, error: 'Фрагмент не найден' });
    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/video/thumb/:fragmentId/:time — кадр видео (из кэша или ленивая генерация ffmpeg)
router.get('/thumb/:fragmentId/:time', async (req, res) => {
  const { fragmentId, time } = req.params;
  const thumbPath = path.join(THUMBS_DIR, `${fragmentId}_${time}.jpg`);

  if (fs.existsSync(thumbPath)) {
    return res.sendFile(thumbPath);
  }

  const client = await connectDB();
  try {
    const frag = await client.query(
      `SELECT f.media_file_id
       FROM videoseminar_video_fragments f
       WHERE f.id = $1`,
      [fragmentId]
    );
    if (frag.rows.length === 0) return res.status(404).json({ success: false, error: 'Фрагмент не найден' });

    const videoPath = await ensureVideoCached(frag.rows[0].media_file_id);

    execFile('ffmpeg', [
      '-ss', String(time),
      '-i', videoPath,
      '-frames:v', '1',
      '-q:v', '2',
      thumbPath
    ], { timeout: 60000 }, (error) => {
      if (error) {
        console.error('[ERROR] thumb generation:', error.message);
        return res.status(500).json({ success: false, error: 'Не удалось извлечь кадр' });
      }
      res.sendFile(thumbPath);
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// DELETE /api/video/fragments/:id — удалить фрагмент (и его сгенерированные скрины)
router.delete('/fragments/:id', requireAuth, async (req, res) => {
  const client = await connectDB();
  try {
    // чистим файлы скринов этого фрагмента (имена: `${fragmentId}_<time>.jpg`)
    const prefix = `${req.params.id}_`;
    try {
      fs.readdirSync(THUMBS_DIR)
        .filter(name => name.startsWith(prefix))
        .forEach(name => fs.unlinkSync(path.join(THUMBS_DIR, name)));
    } catch (e) { /* скрины не критичны, удаляем что есть */ }

    const result = await client.query(
      'DELETE FROM videoseminar_video_fragments WHERE id = $1 RETURNING *',
      [req.params.id]
    );
    if (result.rowCount === 0) return res.status(404).json({ success: false, error: 'Фрагмент не найден' });
    res.json({ success: true });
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
    await client.query('BEGIN');
    // Связи карточек раздела — до того, как карточки уйдут каскадом вместе с разделом
    await client.query(
      `DELETE FROM entity_media
       WHERE entity_type = 'videocard'
         AND entity_id IN (SELECT id FROM videoseminar_cards WHERE section_id = $1)`,
      [req.params.id]
    );
    await client.query('DELETE FROM videoseminar_sections WHERE id = $1', [req.params.id]);
    await client.query('COMMIT');
    res.json({ success: true });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (e) { /* уже откатано */ }
    res.status(500).json({ success: false, error: error.message });
  }
});


// PUT /api/video/sections/:id — обновить раздел.
// COALESCE: обновляются только переданные поля — правка названия не стирает описание и порядок
router.put('/sections/:id', requireAuth, async (req, res) => {
  const { title, description, order_index } = req.body;
  const client = await connectDB();
  try {
    const result = await client.query(
      `UPDATE videoseminar_sections
       SET title = COALESCE($1, title),
           description = COALESCE($2, description),
           order_index = COALESCE($3, order_index)
       WHERE id = $4 RETURNING *`,
      [title ?? null, description ?? null, order_index ?? null, req.params.id]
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
    // Карточки раздела + счётчик «что увидит зритель»: каждая картинка +1,
    // каждый видеофрагмент +1, видео без единого фрагмента +1 (оно целиком и есть «одно разное»)
    const cardsRes = await client.query(
      `SELECT c.*, COALESCE(m.cnt, 0) AS fragment_count
       FROM videoseminar_cards c
       LEFT JOIN (
         SELECT u.card_id, COUNT(*) AS cnt
         FROM (
           -- фрагменты: по одному на каждый
           SELECT f.card_id, 'f' || f.id AS item_key
           FROM videoseminar_video_fragments f
           UNION ALL
           -- картинки, аудио и документы: уникальный файл = +1, дубли связи не удваивают счётчик
           SELECT DISTINCT em.entity_id, 'm' || em.media_file_id
           FROM entity_media em
           JOIN media_files mf ON mf.id = em.media_file_id
           WHERE em.entity_type = 'videocard' AND mf.file_type IN ('image', 'audio', 'document')
           UNION ALL
           -- видео, у которого в этой карточке нет ни одного фрагмента
           SELECT DISTINCT em.entity_id, 'v' || em.media_file_id
           FROM entity_media em
           JOIN media_files mf ON mf.id = em.media_file_id
           WHERE em.entity_type = 'videocard' AND mf.file_type = 'video'
             AND NOT EXISTS (
               SELECT 1 FROM videoseminar_video_fragments f
               WHERE f.card_id = em.entity_id AND f.media_file_id = em.media_file_id
             )
         ) u
         GROUP BY u.card_id
       ) m ON m.card_id = c.id
       WHERE c.section_id = $1
       ORDER BY c.order_index ASC, c.created_at ASC`,
      [req.params.sectionId]
    );


    res.json({ success: true, data: cardsRes.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/video/cards/:id — одна карточка
router.get('/cards/:id', requireAuth, async (req, res) => {
  const client = await connectDB();
  try {
    const result = await client.query(
      'SELECT * FROM videoseminar_cards WHERE id = $1',
      [req.params.id]
    );
    if (result.rowCount === 0) return res.status(404).json({ success: false, error: 'Карточка не найдена' });
    res.json({ success: true, data: result.rows[0] });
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
    await client.query('BEGIN');
    // Сначала связи карточки с медиафайлами — иначе останутся висячие строки
    await client.query(
      "DELETE FROM entity_media WHERE entity_type = 'videocard' AND entity_id = $1",
      [req.params.id]
    );
    await client.query('DELETE FROM videoseminar_cards WHERE id = $1', [req.params.id]);
    await client.query('COMMIT');
    res.json({ success: true });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (e) { /* уже откатано */ }
    res.status(500).json({ success: false, error: error.message });
  }
});

// PUT /api/video/cards/:id — обновить карточку.
// COALESCE: обновляются только переданные поля — смена порядка не трогает название и описание
router.put('/cards/:id', requireAuth, async (req, res) => {
  const { title, description, order_index } = req.body;
  const client = await connectDB();
  try {
    const result = await client.query(
      `UPDATE videoseminar_cards
       SET title = COALESCE($1, title),
           description = COALESCE($2, description),
           order_index = COALESCE($3, order_index)
       WHERE id = $4 RETURNING *`,
      [title ?? null, description ?? null, order_index ?? null, req.params.id]
    );
    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});


// ==================== КОПИРОВАНИЕ И ПЕРЕМЕЩЕНИЕ ====================

// Копирование карточки со всеми фрагментами в раздел (внутри открытой транзакции).
// Медиафайлы остаются общими — копируются только записи фрагментов, поэтому
// правка таймкодов в копии не задевает оригинал
async function copyCardRow(client, srcCard, targetSectionId) {
  const ord = await client.query(
    'SELECT COALESCE(MAX(order_index), -1) + 1 AS next FROM videoseminar_cards WHERE section_id = $1',
    [targetSectionId]
  );
  const ins = await client.query(
    `INSERT INTO videoseminar_cards (section_id, title, description, order_index)
     VALUES ($1, $2, $3, $4) RETURNING *`,
    [targetSectionId, srcCard.title, srcCard.description, ord.rows[0].next]
  );
  const newId = ins.rows[0].id;
  // Копируем фрагменты (у копии свои таймкоды — правка копии не задевает оригинал)
  await client.query(
    `INSERT INTO videoseminar_video_fragments (card_id, media_file_id, start_time, end_time, thumbnail_time)
     SELECT $1, media_file_id, start_time, end_time, thumbnail_time
     FROM videoseminar_video_fragments WHERE card_id = $2`,
    [newId, srcCard.id]
  );
  // Копируем связи карточки с медиафайлами (entity_media): медиафайлы остаются общими,
  // но у копии — собственные строки связей со своим entity_id
  await client.query(
    `INSERT INTO entity_media (media_file_id, entity_type, entity_id, relation_type, display_order, metadata)
     SELECT media_file_id, entity_type, $1, relation_type, display_order, metadata
     FROM entity_media
     WHERE entity_type = 'videocard' AND entity_id = $2`,
    [newId, srcCard.id]
  );
  return ins.rows[0];
}

// Копирование раздела со всеми карточками и фрагментами в семинар (внутри открытой транзакции)
async function copySectionRow(client, srcSection, targetSeminarId, titleSuffix = '') {
  const ord = await client.query(
    'SELECT COALESCE(MAX(order_index), -1) + 1 AS next FROM videoseminar_sections WHERE seminar_id = $1',
    [targetSeminarId]
  );
  const ins = await client.query(
    `INSERT INTO videoseminar_sections (seminar_id, title, description, order_index)
     VALUES ($1, $2, $3, $4) RETURNING *`,
    [targetSeminarId, `${srcSection.title}${titleSuffix}`, srcSection.description, ord.rows[0].next]
  );
  const cardsRes = await client.query(
    'SELECT * FROM videoseminar_cards WHERE section_id = $1',
    [srcSection.id]
  );
  for (const c of cardsRes.rows) {
    await copyCardRow(client, c, ins.rows[0].id);
  }
  return ins.rows[0];
}

// POST /api/video/cards/:id/copy — копия карточки (с фрагментами) в выбранный раздел
router.post('/cards/:id/copy', requireAuth, async (req, res) => {
  const { target_section_id } = req.body;
  if (!target_section_id) return res.status(400).json({ success: false, error: 'target_section_id обязателен' });
  const client = await connectDB();
  try {
    await client.query('BEGIN');
    const src = await client.query('SELECT * FROM videoseminar_cards WHERE id = $1', [req.params.id]);
    if (src.rowCount === 0) { await client.query('ROLLBACK'); return res.status(404).json({ success: false, error: 'Карточка не найдена' }); }
    const copy = await copyCardRow(client, src.rows[0], target_section_id);
    const sem = await client.query('SELECT seminar_id FROM videoseminar_sections WHERE id = $1', [target_section_id]);
    await client.query('COMMIT');
    res.json({ success: true, data: { card: copy, seminar_id: sem.rows[0] ? sem.rows[0].seminar_id : null } });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (e) { /* уже откатано */ }
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/video/cards/:id/move — переместить карточку в выбранный раздел (в конец)
router.post('/cards/:id/move', requireAuth, async (req, res) => {
  const { target_section_id } = req.body;
  if (!target_section_id) return res.status(400).json({ success: false, error: 'target_section_id обязателен' });
  const client = await connectDB();
  try {
    const result = await client.query(
      `UPDATE videoseminar_cards
       SET section_id = $1,
           order_index = (SELECT COALESCE(MAX(order_index), -1) + 1 FROM videoseminar_cards WHERE section_id = $1)
       WHERE id = $2 RETURNING *`,
      [target_section_id, req.params.id]
    );
    if (result.rowCount === 0) return res.status(404).json({ success: false, error: 'Карточка не найдена' });
    const sem = await client.query('SELECT seminar_id FROM videoseminar_sections WHERE id = $1', [target_section_id]);
    res.json({ success: true, data: { card: result.rows[0], seminar_id: sem.rows[0] ? sem.rows[0].seminar_id : null } });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/video/sections/:id/copy — копия раздела (с карточками и фрагментами) в семинар
router.post('/sections/:id/copy', requireAuth, async (req, res) => {
  const { target_seminar_id } = req.body;
  if (!target_seminar_id) return res.status(400).json({ success: false, error: 'target_seminar_id обязателен' });
  const client = await connectDB();
  try {
    await client.query('BEGIN');
    const src = await client.query('SELECT * FROM videoseminar_sections WHERE id = $1', [req.params.id]);
    if (src.rowCount === 0) { await client.query('ROLLBACK'); return res.status(404).json({ success: false, error: 'Раздел не найден' }); }
    const copy = await copySectionRow(client, src.rows[0], target_seminar_id, ' (копия)');
    await client.query('COMMIT');
    res.json({ success: true, data: { section: copy, seminar_id: target_seminar_id } });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (e) { /* уже откатано */ }
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/video/sections/:id/move — переместить раздел (с карточками) в семинар (в конец)
router.post('/sections/:id/move', requireAuth, async (req, res) => {
  const { target_seminar_id } = req.body;
  if (!target_seminar_id) return res.status(400).json({ success: false, error: 'target_seminar_id обязателен' });
  const client = await connectDB();
  try {
    const result = await client.query(
      `UPDATE videoseminar_sections
       SET seminar_id = $1,
           order_index = (SELECT COALESCE(MAX(order_index), -1) + 1 FROM videoseminar_sections WHERE seminar_id = $1)
       WHERE id = $2 RETURNING *`,
      [target_seminar_id, req.params.id]
    );
    if (result.rowCount === 0) return res.status(404).json({ success: false, error: 'Раздел не найден' });
    res.json({ success: true, data: { section: result.rows[0], seminar_id: target_seminar_id } });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/video/seminars/:id/copy — копия семинара со всеми разделами, карточками и фрагментами.
// Копия создаётся НЕ публичной (is_public = false) — публичность включается вручную
router.post('/seminars/:id/copy', requireAuth, async (req, res) => {
  const client = await connectDB();
  try {
    await client.query('BEGIN');
    const src = await client.query('SELECT * FROM videoseminar_seminars WHERE id = $1', [req.params.id]);
    if (src.rowCount === 0) { await client.query('ROLLBACK'); return res.status(404).json({ success: false, error: 'Семинар не найден' }); }
    const seminar = src.rows[0];
    const newSem = await client.query(
      `INSERT INTO videoseminar_seminars (title, description, is_public)
       VALUES ($1, $2, false) RETURNING *`,
      [`${seminar.title} (копия)`, seminar.description]
    );
    const sections = await client.query(
      'SELECT * FROM videoseminar_sections WHERE seminar_id = $1 ORDER BY order_index ASC',
      [seminar.id]
    );
    for (const s of sections.rows) {
      await copySectionRow(client, s, newSem.rows[0].id);
    }
    await client.query('COMMIT');
    res.json({ success: true, data: newSem.rows[0] });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (e) { /* уже откатано */ }
    res.status(500).json({ success: false, error: error.message });
  }
});


// ==================== ВИТРИНА ДЛЯ ЗРИТЕЛЕЙ ====================

// GET /api/video/seminars/view — список семинаров со статистикой (для вошедших)
router.get('/seminars/view', requireAuth, async (req, res) => {
  const client = await connectDB();
  try {
    const result = await client.query(
      `SELECT s.*,
        (SELECT COUNT(*) FROM videoseminar_sections sec WHERE sec.seminar_id = s.id) AS section_count,
        (SELECT COUNT(*) FROM videoseminar_cards c
          WHERE c.section_id IN (SELECT id FROM videoseminar_sections WHERE seminar_id = s.id)) AS card_count,
        (SELECT COUNT(*) FROM entity_media em
          WHERE em.entity_type = 'videocard' AND em.entity_id IN (
            SELECT c.id FROM videoseminar_cards c
            WHERE c.section_id IN (SELECT id FROM videoseminar_sections WHERE seminar_id = s.id)
          )) AS media_count
       FROM videoseminar_seminars s
       ORDER BY s.created_at DESC`
    );
    res.json({ success: true, data: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/video/seminars/:id/feed — весь скелет семинара одним ответом:
// семинар → разделы → карточки → медиа (с display_order) → фрагменты
router.get('/seminars/:id/feed', requireAuth, async (req, res) => {
  // Кривой id не сравниваем с UUID — сразу 404, иначе Postgres даёт 500
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id)) {
    return res.status(404).json({ success: false, error: 'Семинар не найден или недоступен' });
  }
  const client = await connectDB();
  try {
    const seminarRes = await client.query(
      'SELECT * FROM videoseminar_seminars WHERE id = $1',
      [req.params.id]
    );

    if (seminarRes.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Семинар не найден' });
    }

    const sectionsRes = await client.query(
      'SELECT * FROM videoseminar_sections WHERE seminar_id = $1 ORDER BY order_index ASC, created_at ASC',
      [req.params.id]
    );
    const sections = sectionsRes.rows;

    const cardIds = [];
    const cardsBySection = {};
    if (sections.length > 0) {
      const cardsRes = await client.query(
        `SELECT * FROM videoseminar_cards WHERE section_id = ANY($1)
         ORDER BY order_index ASC, created_at ASC`,
        [sections.map(s => s.id)]
      );
      for (const c of cardsRes.rows) {
        cardIds.push(c.id);
        (cardsBySection[c.section_id] = cardsBySection[c.section_id] || []).push(c);
      }
    }

    const mediaByCard = {};
    const fragsByCard = {};
    if (cardIds.length > 0) {
      const mediaRes = await client.query(
        `SELECT m.*, em.entity_id AS card_id, em.display_order
         FROM entity_media em
         JOIN media_files m ON m.id = em.media_file_id
         WHERE em.entity_type = 'videocard' AND em.entity_id = ANY($1)
         ORDER BY em.display_order NULLS LAST, m.created_at ASC`,
        [cardIds]
      );
      for (const m of mediaRes.rows) {
        (mediaByCard[m.card_id] = mediaByCard[m.card_id] || []).push(m);
      }
      const fragRes = await client.query(
        'SELECT * FROM videoseminar_video_fragments WHERE card_id = ANY($1)',
        [cardIds]
      );
      for (const f of fragRes.rows) {
        (fragsByCard[f.card_id] = fragsByCard[f.card_id] || []).push(f);
      }
    }

    const data = {
      seminar: seminarRes.rows[0],
      sections: sections.map(sec => ({
        ...sec,
        cards: (cardsBySection[sec.id] || []).map(c => ({
          ...c,
          media: mediaByCard[c.id] || [],
          fragments: fragsByCard[c.id] || []
        }))
      }))
    };
    res.json({ success: true, data });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/video/public/list — публичные семинары (без логина)
router.get('/public/list', async (req, res) => {
  const client = await connectDB();
  try {
    const result = await client.query(
      `SELECT s.*,
        (SELECT COUNT(*) FROM videoseminar_sections sec WHERE sec.seminar_id = s.id) AS section_count,
        (SELECT COUNT(*) FROM videoseminar_cards c
          WHERE c.section_id IN (SELECT id FROM videoseminar_sections WHERE seminar_id = s.id)) AS card_count,
        (SELECT COUNT(*) FROM entity_media em
          WHERE em.entity_type = 'videocard' AND em.entity_id IN (
            SELECT c.id FROM videoseminar_cards c
            WHERE c.section_id IN (SELECT id FROM videoseminar_sections WHERE seminar_id = s.id)
          )) AS media_count
       FROM videoseminar_seminars s
       WHERE s.is_public = TRUE
       ORDER BY s.created_at DESC`
    );
    res.json({ success: true, data: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/video/public/seminars/:id/feed — фид публичного семинара (без логина).
// Отдаёт только семинары с is_public = TRUE — остальной контент Ларчика недоступен.
router.get('/public/seminars/:id/feed', async (req, res) => {
  // Кривой id (обрезанный, изменённый) не сравниваем с UUID — сразу 404, иначе Postgres даёт 500
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id)) {
    return res.status(404).json({ success: false, error: 'Семинар не найден или недоступен' });
  }
  const client = await connectDB();
  try {
    const seminarRes = await client.query(
      'SELECT * FROM videoseminar_seminars WHERE id = $1 AND is_public = TRUE',
      [req.params.id]
    );

    if (seminarRes.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Семинар не найден или недоступен' });
    }

    const sectionsRes = await client.query(
      'SELECT * FROM videoseminar_sections WHERE seminar_id = $1 ORDER BY order_index ASC, created_at ASC',
      [req.params.id]
    );
    const sections = sectionsRes.rows;

    const cardIds = [];
    const cardsBySection = {};
    if (sections.length > 0) {
      const cardsRes = await client.query(
        `SELECT * FROM videoseminar_cards WHERE section_id = ANY($1)
         ORDER BY order_index ASC, created_at ASC`,
        [sections.map(s => s.id)]
      );
      for (const c of cardsRes.rows) {
        cardIds.push(c.id);
        (cardsBySection[c.section_id] = cardsBySection[c.section_id] || []).push(c);
      }
    }

    const mediaByCard = {};
    const fragsByCard = {};
    if (cardIds.length > 0) {
      const mediaRes = await client.query(
        `SELECT m.*, em.entity_id AS card_id, em.display_order
         FROM entity_media em
         JOIN media_files m ON m.id = em.media_file_id
         WHERE em.entity_type = 'videocard' AND em.entity_id = ANY($1)
         ORDER BY em.display_order NULLS LAST, m.created_at ASC`,
        [cardIds]
      );
      for (const m of mediaRes.rows) {
        (mediaByCard[m.card_id] = mediaByCard[m.card_id] || []).push(m);
      }
      const fragRes = await client.query(
        'SELECT * FROM videoseminar_video_fragments WHERE card_id = ANY($1)',
        [cardIds]
      );
      for (const f of fragRes.rows) {
        (fragsByCard[f.card_id] = fragsByCard[f.card_id] || []).push(f);
      }
    }

    const data = {
      seminar: seminarRes.rows[0],
      sections: sections.map(sec => ({
        ...sec,
        cards: (cardsBySection[sec.id] || []).map(c => ({
          ...c,
          media: mediaByCard[c.id] || [],
          fragments: fragsByCard[c.id] || []
        }))
      }))
    };
    res.json({ success: true, data });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});


module.exports = router;