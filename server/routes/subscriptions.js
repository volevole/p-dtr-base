// server/routes/subscriptions.js — подписки и публичные ссылки на семинары
const express = require('express');
const router = express.Router();
const { connectDB } = require('../db');                                  // как в auth.js
const { requireAuth, requireRole } = require('../middleware/auth');      // как в auth.js
const isAdmin = requireRole('admin'); // админ у вас — роль 'admin' в user_roles



// ────────── Публичные ссылки на семинары ──────────

// POST /api/admin/seminar-links — выпустить ссылку
router.post('/admin/seminar-links', requireAuth, isAdmin, async (req, res) => {
  const client = await connectDB();
  try {
    const { seminar_id, expires_at, label } = req.body;
    if (!seminar_id || !expires_at) {
      return res.status(400).json({ success: false, error: 'Нужны seminar_id и expires_at' });
    }
    const result = await client.query(
      `INSERT INTO subscriptions_seminar_links (seminar_id, label, expires_at)
       VALUES ($1, $2, $3::date) RETURNING id, expires_at, label`,
      [seminar_id, label || null, expires_at]
    );
    const link = result.rows[0];
    const exp = new Date(link.expires_at);
    const expStr = `${String(exp.getDate()).padStart(2, '0')}-${String(exp.getMonth() + 1).padStart(2, '0')}-${exp.getFullYear()}`;
    res.json({
      success: true,
      data: {
        id: link.id,
        label: link.label,
        expires_at: link.expires_at,
        url: `https://react.c-e.ru/larchik/seminar/public/l/${link.id}?expiration=${expStr}`,
      },
    });
  } catch (error) {
    console.error('[ERROR] POST /api/admin/seminar-links:', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/admin/seminar-links?seminar_id=... — список выпущенных ссылок
router.get('/admin/seminar-links', requireAuth, isAdmin, async (req, res) => {
  const client = await connectDB();
  try {
    const result = await client.query(
      `SELECT l.*, s.title AS seminar_title,
         concat('https://react.c-e.ru/larchik/seminar/public/l/', l.id,
                '?expiration=', to_char(l.expires_at, 'DD-MM-YYYY')) AS url
       FROM subscriptions_seminar_links l
       JOIN videoseminar_seminars s ON s.id = l.seminar_id
       WHERE ($1::uuid IS NULL OR l.seminar_id = $1)
       ORDER BY l.created_at DESC`,
      [req.query.seminar_id || null]
    );
    res.json({ success: true, data: result.rows });
  } catch (error) {
    console.error('[ERROR] GET /api/admin/seminar-links:', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// DELETE /api/admin/seminar-links/:id — отозвать ссылку досрочно.
// Строку не удаляем: срок уходит в прошлое, перешедшие видят «Срок действия ссылки истёк»,
// а ссылка остаётся в списке с пометкой «истекла»
router.delete('/admin/seminar-links/:id', requireAuth, isAdmin, async (req, res) => {
  const client = await connectDB();
  try {
    const upd = await client.query(
      'UPDATE subscriptions_seminar_links SET expires_at = CURRENT_DATE - 1 WHERE id = $1 RETURNING id',
      [req.params.id]
    );
    if (upd.rowCount === 0) {
      return res.status(404).json({ success: false, error: 'Ссылка не найдена' });
    }
    res.json({ success: true });
  } catch (error) {
    console.error('[ERROR] DELETE /api/admin/seminar-links/:id:', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ────────── Выдача подписок админом (без шлюза) ──────────

const PLAN_DURATIONS = {
  seminar_demo: 8,    // дней
  seminar: null,      // бессрочно, 256 ₽
  start: null,        // базовый план, бесплатно (лимиты — фаза 1)
};

// POST /api/admin/subscriptions — выдать подписку
router.post('/admin/subscriptions', isAdmin, async (req, res) => {
  const client = await connectDB();
  try {
    const { user_id, plan_code, seminar_id } = req.body;
    if (!(plan_code in PLAN_DURATIONS)) {
      return res.status(400).json({ success: false, error: `План «${plan_code}» пока не заведён` });
    }
    // Защита от повторного демо: демо одного семинара выдаётся юзеру один раз
    if (plan_code === 'seminar_demo') {
      const dup = await client.query(
        `SELECT 1 FROM subscriptions_user
         WHERE user_id = $1 AND plan_code = 'seminar_demo' AND seminar_id = $2 LIMIT 1`,
        [user_id, seminar_id]
      );
      if (dup.rows.length > 0) {
        return res.status(409).json({ success: false, error: 'Демо этого семинара уже выдавалось этому пользователю' });
      }
    }
    const days = PLAN_DURATIONS[plan_code];
    const expires = days ? new Date(Date.now() + days * 24 * 3600 * 1000) : null;
    const result = await client.query(
      `INSERT INTO subscriptions_user (user_id, plan_code, seminar_id, expires_at)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [user_id, plan_code, seminar_id || null, expires]
    );
    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    console.error('[ERROR] POST /api/admin/subscriptions:', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/subscription-requests — заявка на покупку подписки (без шлюза)
router.post('/requests', requireAuth, async (req, res) => {
  const client = await connectDB();
  try {
    const { plan_code, seminar_id } = req.body;
    const result = await client.query(
      `INSERT INTO subscriptions_requests (user_id, plan_code, seminar_id)
       VALUES ($1, $2, $3) RETURNING *`,
      [req.user.id, plan_code || 'seminar', seminar_id || null]
    );
    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    console.error('[ERROR] POST /api/subscriptions/requests:', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ────────── Проверка доступа к семинару ──────────

// Обёртка для любого роута контента семинара (видео-фид, карточки)
const hasSeminarAccess = async (client, userId, seminarId) => {
  const r = await client.query(
    `SELECT 1 FROM subscriptions_user
     WHERE user_id = $1 AND seminar_id = $2
       AND plan_code IN ('seminar', 'seminar_demo')
       AND (expires_at IS NULL OR expires_at > now())
     LIMIT 1`,
    [userId, seminarId]
  );
  return r.rows.length > 0;
};

module.exports = router;
module.exports.hasSeminarAccess = hasSeminarAccess;
