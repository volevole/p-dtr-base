// server/routes/subscriptions.js — подписки и публичные ссылки на семинары
const express = require('express');
const router = express.Router();
const { connectDB } = require('../db');                                  // как в auth.js
const { requireAuth, requireRole } = require('../middleware/auth');      // как в auth.js
const isAdmin = requireRole('admin'); // админ у вас — роль 'admin' в user_roles
const { notifyAdmins, notifyUser } = require('../services/notifications');




// ────────── Публичные ссылки на семинары ──────────

// POST /api/subscriptions/admin/seminar-links — выпустить ссылку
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

// DELETE /api/subscriptions/admin/seminar-links/:id — отозвать ссылку досрочно.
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

// Каталог планов — единственный источник правды, общий с фронтом (src/config/subscriptionPlans.json).
// Сроки, цены и лимиты меняются в одном файле; после правки — рестарт бэкенда
const PLANS = require('../../src/config/subscriptionPlans.json');

// POST /api/subscriptions/admin/subscriptions — выдать подписку
router.post('/admin/subscriptions', isAdmin, async (req, res) => {
  const client = await connectDB();
  try {
    const { user_id, plan_code, seminar_id, note } = req.body;
    if (!PLANS[plan_code]) {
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
    const days = PLANS[plan_code].durationDays;
    const expires = days ? new Date(Date.now() + days * 24 * 3600 * 1000) : null;
    const result = await client.query(
      `INSERT INTO subscriptions_user (user_id, plan_code, seminar_id, expires_at, note)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [user_id, plan_code, seminar_id || null, expires, note || null]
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
    // Белый список планов: посторонние коды не пропускаем
    const plan = PLANS[plan_code] ? plan_code : 'seminar';
    // Демо одного семинара — один раз за всю историю юзера: и заявки, и выданные подписки
    if (plan === 'seminar_demo' && seminar_id) {
      const dupReq = await client.query(
        `SELECT 1 FROM subscriptions_requests
         WHERE user_id = $1 AND seminar_id = $2 AND plan_code = 'seminar_demo' LIMIT 1`,
        [req.user.id, seminar_id]
      );
      const dupSub = await client.query(
        `SELECT 1 FROM subscriptions_user
         WHERE user_id = $1 AND seminar_id = $2 AND plan_code = 'seminar_demo' LIMIT 1`,
        [req.user.id, seminar_id]
      );
      if (dupReq.rows.length > 0 || dupSub.rows.length > 0) {
        return res.status(409).json({ success: false, error: 'Демо-доступ на этот семинар уже запрашивался' });
      }
    }
    const result = await client.query(
      `INSERT INTO subscriptions_requests (user_id, plan_code, seminar_id)
       VALUES ($1, $2, $3) RETURNING *`,
      [req.user.id, plan, seminar_id || null]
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

// GET /api/subscriptions/demo-check/:seminarId — статус демо-доступа по семинару:
// granted — демо уже выдавалось, request_exists — заявка на демо уже отправлялась
// (в том числе ждёт обработки админом). Отклонённая заявка тоже считается — по постановке
router.get('/demo-check/:seminarId', requireAuth, async (req, res) => {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.seminarId)) {
    return res.json({ success: true, data: { request_exists: false, granted: false } });
  }
  const client = await connectDB();
  try {
    const reqRes = await client.query(
      "SELECT 1 FROM subscriptions_requests WHERE user_id = $1 AND seminar_id = $2 AND plan_code = 'seminar_demo' LIMIT 1",
      [req.user.id, req.params.seminarId]
    );
    const subRes = await client.query(
      "SELECT 1 FROM subscriptions_user WHERE user_id = $1 AND seminar_id = $2 AND plan_code = 'seminar_demo' LIMIT 1",
      [req.user.id, req.params.seminarId]
    );
    res.json({
      success: true,
      data: { request_exists: reqRes.rows.length > 0, granted: subRes.rows.length > 0 },
    });
  } catch (error) {
    console.error('[ERROR] GET /api/subscriptions/demo-check/:seminarId:', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ────────── Управление подписками (админка) ──────────

// GET /api/subscriptions/admin/subscription-requests — все заявки (опционально по юзеру, для отчёта)
router.get('/admin/subscription-requests',requireAuth, isAdmin, async (req, res) => {
  const client = await connectDB();
  try {
    const result = await client.query(
      `SELECT r.*, u.name AS user_name, u.phone AS user_phone, u.email AS user_email,
              u.avatar_url AS user_avatar_url, s.title AS seminar_title
       FROM subscriptions_requests r
       LEFT JOIN users u ON u.id = r.user_id
       LEFT JOIN videoseminar_seminars s ON s.id = r.seminar_id
       WHERE ($1::uuid IS NULL OR r.user_id = $1)
       ORDER BY r.created_at DESC`,
      [req.query.user_id || null]
    );
    res.json({ success: true, data: result.rows });
  } catch (error) {
    console.error('[ERROR] GET /api/subscriptions/admin/subscription-requests:', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/subscriptions/admin/subscriptions — все выданные подписки (опционально по юзеру)
router.get('/admin/subscriptions',requireAuth, isAdmin, async (req, res) => {
  const client = await connectDB();
  try {
    const result = await client.query(
      `SELECT su.*, u.name AS user_name, u.phone AS user_phone, u.email AS user_email,
              u.avatar_url AS user_avatar_url, s.title AS seminar_title,
              (su.expires_at IS NULL OR su.expires_at > now()) AS is_active
       FROM subscriptions_user su
       LEFT JOIN users u ON u.id = su.user_id
       LEFT JOIN videoseminar_seminars s ON s.id = su.seminar_id
       WHERE ($1::uuid IS NULL OR su.user_id = $1)
       ORDER BY su.created_at DESC`,
      [req.query.user_id || null]
    );
    res.json({ success: true, data: result.rows });
  } catch (error) {
    console.error('[ERROR] GET /api/subscriptions/admin/subscriptions:', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/subscriptions/admin/subscription-requests/:id/grant — выдать подписку по заявке:
// строка в subscriptions_user (срок из каталога PLANS) + пометить заявку как granted
router.post('/admin/subscription-requests/:id/grant',requireAuth, isAdmin, async (req, res) => {
  const client = await connectDB();
  try {
    const q = await client.query('SELECT * FROM subscriptions_requests WHERE id = $1', [req.params.id]);
    if (q.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Заявка не найдена' });
    }
    const request = q.rows[0];
    if (request.status !== 'pending') {
      return res.status(409).json({ success: false, error: 'Заявка уже обработана' });
    }
    if (!PLANS[request.plan_code]) {
      return res.status(400).json({ success: false, error: `План «${request.plan_code}» пока не заведён` });
    }
    // Защита от второго демо — та же, что и при ручной выдаче
    if (request.plan_code === 'seminar_demo' && request.seminar_id) {
      const dup = await client.query(
        `SELECT 1 FROM subscriptions_user
         WHERE user_id = $1 AND plan_code = 'seminar_demo' AND seminar_id = $2 LIMIT 1`,
        [request.user_id, request.seminar_id]
      );
      if (dup.rows.length > 0) {
        return res.status(409).json({ success: false, error: 'Демо этого семинара уже выдавалось этому пользователю' });
      }
    }
    const days = PLANS[request.plan_code].durationDays;
    const expires = days ? new Date(Date.now() + days * 24 * 3600 * 1000) : null;
    const { note } = req.body || {};
    const ins = await client.query(
      `INSERT INTO subscriptions_user (user_id, plan_code, seminar_id, expires_at, note)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [request.user_id, request.plan_code, request.seminar_id, expires, note || null]
    );
    await client.query("UPDATE subscriptions_requests SET status = 'granted' WHERE id = $1", [req.params.id]);

    // Оповещения: юзеру — результат, админам — копия действия
    try {
      let semTitle = null;
      if (request.seminar_id) {
        const sem = await client.query('SELECT title FROM videoseminar_seminars WHERE id = $1', [request.seminar_id]);
        semTitle = sem.rows.length > 0 ? sem.rows[0].title : null;
      }
      const isDemo = request.plan_code === 'seminar_demo';
      const title = isDemo ? '⏱ Демо-доступ открыт' : '✅ Подписка оформлена';
      const body = semTitle
        ? `Доступ к «${semTitle}» открыт${isDemo ? ` на ${PLANS[request.plan_code].durationDays} дней` : ' бессрочно'}.`
        : 'Заявка одобрена администратором.';
      await notifyUser(request.user_id, { title, body, kind: 'sub_granted' });
      await notifyAdmins({ title: '✅ Заявка обработана: выдано', body: `Заявка ${isDemo ? 'на демо' : 'на подписку'}${semTitle ? ` «${semTitle}»` : ''} — выдана.`, kind: 'sub_granted_admin' });
    } catch (e) {
      console.error('[NOTIFY ERROR] grant:', e.message);
    }

    res.json({ success: true, data: ins.rows[0] });

  } catch (error) {
    console.error('[ERROR] POST /api/subscriptions/admin/subscription-requests/:id/grant:', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/subscriptions/admin/subscription-requests/:id/reject — отклонить заявку
router.post('/admin/subscription-requests/:id/reject',requireAuth, isAdmin, async (req, res) => {
  const client = await connectDB();
  try {
    const { note } = req.body || {};
    const upd = await client.query(
      "UPDATE subscriptions_requests SET status = 'rejected', note = COALESCE($2, note) WHERE id = $1 AND status = 'pending' RETURNING id",
      [req.params.id, note || null]
    );
    if (upd.rowCount === 0) {
      return res.status(409).json({ success: false, error: 'Заявка уже обработана или не найдена' });
    }
    // Оповещения: юзеру — отказ с причиной, админам — копия действия
    try {
      const rr = await client.query(
        `SELECT r.user_id, r.plan_code, s.title AS seminar_title
         FROM subscriptions_requests r
         LEFT JOIN videoseminar_seminars s ON s.id = r.seminar_id
         WHERE r.id = $1`,
        [req.params.id]
      );
      if (rr.rows.length > 0) {
        const row = rr.rows[0];
        const semPart = row.seminar_title ? ` на «${row.seminar_title}»` : '';
        const title = row.plan_code === 'seminar_demo' ? '❌ В демо-доступе отказано' : '❌ В подписке отказано';
        const body = `Заявка${semPart} отклонена администратором.${note ? ` Причина: ${note}` : ''}`;
        await notifyUser(row.user_id, { title, body, kind: 'sub_rejected' });
        await notifyAdmins({ title: '❌ Заявка обработана: отклонено', body: `Заявка${semPart} — отклонена.${note ? ` Причина: ${note}` : ''}`, kind: 'sub_rejected_admin' });
      }
    } catch (e) {
      console.error('[NOTIFY ERROR] reject:', e.message);
    }
    res.json({ success: true });
  } catch (error) {
    console.error('[ERROR] POST /api/subscriptions/admin/subscription-requests/:id/reject:', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// PUT /api/subscriptions/admin/subscriptions/:id — правка выданной подписки: срок и примечание
router.put('/admin/subscriptions/:id', requireAuth, isAdmin, async (req, res) => {
  const client = await connectDB();
  try {
    const { expires_at, note } = req.body;
    // expires_at: null = бессрочно, иначе 'YYYY-MM-DD'
    let exp = null;
    if (expires_at) {
      const d = new Date(expires_at);
      if (isNaN(d.getTime())) {
        return res.status(400).json({ success: false, error: 'Некорректная дата' });
      }
      exp = d;
    }
    const upd = await client.query(
      'UPDATE subscriptions_user SET expires_at = $2, note = $3 WHERE id = $1 RETURNING *',
      [req.params.id, exp, note || null]
    );
    if (upd.rowCount === 0) {
      return res.status(404).json({ success: false, error: 'Подписка не найдена' });
    }
    res.json({ success: true, data: upd.rows[0] });
  } catch (error) {
    console.error('[ERROR] PUT /api/subscriptions/admin/subscriptions/:id:', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// PUT /api/subscriptions/admin/subscription-requests/:id/note — примечание к заявке в любой момент
router.put('/admin/subscription-requests/:id/note', requireAuth, isAdmin, async (req, res) => {
  const client = await connectDB();
  try {
    const upd = await client.query(
      'UPDATE subscriptions_requests SET note = $2 WHERE id = $1 RETURNING id',
      [req.params.id, req.body.note || null]
    );
    if (upd.rowCount === 0) {
      return res.status(404).json({ success: false, error: 'Заявка не найдена' });
    }
    res.json({ success: true });
  } catch (error) {
    console.error('[ERROR] PUT /api/subscriptions/admin/subscription-requests/:id/note:', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;
module.exports.hasSeminarAccess = hasSeminarAccess;
