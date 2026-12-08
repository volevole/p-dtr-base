// server/routes/admin-users.js
const express = require('express');
const router = express.Router();
const { connectDB } = require('../db');
const { hashPassword } = require('../auth');
const { requireAuth, requireRole } = require('../middleware/auth');
const { notifyAdmins, notifyUser } = require('../services/notifications');

const SUPPORTED_ROLES = [
  'admin', 
  'admin_content', 
  'pdtr_content', // 👈 Исправлено
  'appointments',
  // 👈 Новые роли в нижнем регистре:
  'supplement_pdtr_advance',
  'supplement_pdtr_intermedia',
  'supplement_pdtr_integrative',
  'supplement_pdtr_sourcecode'
];


  // Все роуты — только для admin
  router.use(requireAuth, requireRole('admin'));
  
      router.get('/', async (req, res) => {
    try {
      const client = await connectDB();
      const result = await client.query(`
        SELECT 
          u.id, u.phone, u.name, u.email, u.is_active, 
          u.created_at, u.last_login_at, u.avatar_url, -- 👈 Добавили avatar_url
          COALESCE(ARRAY_AGG(ur.role) FILTER (WHERE ur.role IS NOT NULL), '{}') AS roles,
          -- 👈 Подсчет клиентов и приёмов
          (SELECT COUNT(*) FROM appt_clients c WHERE c.master_id = u.id) AS clients_count,
          (SELECT COUNT(*) FROM appointments a WHERE a.master_id = u.id) AS appointments_count
        FROM users u
        LEFT JOIN user_roles ur ON ur.user_id = u.id
        GROUP BY u.id -- PostgreSQL обычно требует включать все неагрегированные колонки в GROUP BY
        ORDER BY u.created_at DESC
      `);
      
      res.json({ success: true, users: result.rows });
    } catch (err) {
      console.error('[GET /api/admin/users] Error:', err.message);
      res.status(500).json({ success: false, error: 'Ошибка сервера' });
    }
  });
  
  /**
   * GET /api/admin/users/pending — ожидающие подтверждения
   */
  router.get('/pending', async (req, res) => {
    try {
      const client = await connectDB();
      const result = await client.query(`
        SELECT id, phone, name, email, created_at
        FROM users
        WHERE is_active = false
        ORDER BY created_at ASC
      `);
      
      res.json({ success: true, users: result.rows });
    } catch (err) {
      console.error('[GET /api/admin/users/pending] Error:', err.message);
      res.status(500).json({ success: false, error: 'Ошибка сервера' });
    }
  });
  
  /**
   * POST /api/admin/users/:id/approve — подтвердить + назначить роли
   */
  router.post('/:id/approve', async (req, res) => {
    const { id } = req.params;
    const { roles = [] } = req.body;
    
    // Проверка ролей
    const invalidRoles = roles.filter(r => !SUPPORTED_ROLES.includes(r));
    if (invalidRoles.length > 0) {
      return res.status(400).json({ success: false, error: 'Невалидные роли: ' + invalidRoles.join(', ') });
    }
    
    try {
      const client = await connectDB();
      
      await client.query('BEGIN');
      
      // Активируем
      const result = await client.query(
        'UPDATE users SET is_active = true, updated_at = NOW() WHERE id = $1 RETURNING id',
        [id]
      );
      
      if (result.rowCount === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ success: false, error: 'Пользователь не найден' });
      }
      
      // Удаляем старые роли (если есть) и назначаем новые
      await client.query('DELETE FROM user_roles WHERE user_id = $1', [id]);
      
      for (const role of roles) {
        await client.query(
          'INSERT INTO user_roles (user_id, role) VALUES ($1, $2)',
          [id, role]
        );
      }
      
      // 👈 АВТОМАТИЧЕСКАЯ ВЫДАЧА VISITOR
      if (roles.includes('appointments')) {
        const specCheck = await client.query(
          `SELECT * FROM appt_master_specializations WHERE master_id = $1 AND specialization_code = 'visitor'`,
          [id]
        );
        if (specCheck.rowCount === 0) {
          await client.query(
            `INSERT INTO appt_master_specializations (master_id, specialization_code) VALUES ($1, 'visitor')`,
            [id]
          );
        }
        // 👈 Создаем дефолтную настройку уведомлений для роли appointments, если её еще нет
        await client.query(
          `INSERT INTO user_settings (user_id, key, value) 
          VALUES ($1, 'notification_lead_minutes', '60') 
          ON CONFLICT (user_id, key) DO NOTHING`,
          [id]
        );
      }


      await client.query('COMMIT');

      // Оповещения: юзеру (сейчас каналов у него нет — сработает с InApp), и отправится по е-мейл
      // админам — копия события. Напоминания крона о заявке прекратятся сами:
      // is_active стал true
      try {
        const uq = await client.query('SELECT name, phone FROM users WHERE id = $1', [id]);
        const u = uq.rows[0];
        // Описание доступов — только в письмо, пуш и мессенджеры остаются короткими
        // {link} в emailBody заменяется в deliverAlert на реальный адрес приложения
        const roleBlocks = [];

        roleBlocks.push(
          'Добро пожаловать в Ларчик!\n' +
          '\n' +
          'Теперь можно войти в Ларчик по ссылке {link}\n' +
          'В качестве логина используйте Ваш номер телефона.'
        );

        if (roles.includes('appointments')) {
          roleBlocks.push(
            'Вам предоставлен доступ к основному разделу Ларчика — «appointments»: это органайзер для обычной жизни, работы и учёбы.\n' +
            'А если ваша работа связана с приёмом клиентов — вы массажист, тренер, доктор, косметолог, парикмахер или мастер другого профиля — для вас это ещё и полноценный инструмент ведения записей: расписание сеансов, клиентская база, история приёмов и напоминания о предстоящих встречах.\n' +
            'На стартовом плане это абсолютно бесплатно.'
          );
        }
        if (roles.includes('pdtr_content')) {
          roleBlocks.push(
            'Также вам доступен раздел «База знаний P-DTR». В нём в удобном виде собраны материалы пяти базовых семинаров Школы P-DTR-global (и не только): любой материал легко найти и быстро освежить в памяти.\n' +
            'Раздел постоянно пополняется. Доступ — только для студентов школы.'
          );
        }

        // Блок для всех — в конце письма
        roleBlocks.push(
          'Кроме того, вам предоставлен доступ к сервису видеосеминаров: в удобной форме в нём собраны материалы семинаров, которые вы уже прошли. Записи можно пересматривать в любое время и освежать в памяти пройденное.\n' +
          'Доступ к конкретному семинару, как правило, открывается только для тех, кто посетил семинары очно.'
        );

        // Подпись — завершает письмо
        roleBlocks.push('С уважением,\nкоманда Ларчика');

        const emailBody = roleBlocks.join('\n\n');

        await notifyUser(id, {
          title: '✅ Регистрация одобрена',
          body: 'Добро пожаловать в Ларчик! Теперь можно войти.\nВ качестве логина используйте Ваш номер телефона.',
          emailBody,
          url: '/larchik/login', kind: 'reg_approved', email: true
        });

        await notifyAdmins({ title: '✅ Регистрация одобрена', body: `${u?.name || 'Без имени'}${u?.phone ? `, ${u.phone}` : ''} — подтверждён, роли: ${roles.join(', ') || '—'}`, kind: 'reg_approved_admin' });
      } catch (e) {
        console.error('[NOTIFY ERROR] approve:', e.message);
      }

      res.json({ success: true, message: 'Пользователь подтверждён' });
    } catch (err) {
      console.error('[POST /api/admin/users/:id/approve] Error:', err.message);
      res.status(500).json({ success: false, error: 'Ошибка сервера' });
    }
  });
  
  /**
   * POST /api/admin/users/:id/reject — отклонить (удалить)
   */
  router.post('/:id/reject', async (req, res) => {
    try {
      const client = await connectDB();
      // Сначала — email об отказе (данные юзера нужны до удаления), затем DELETE
      try {
        const uq = await client.query('SELECT name, email FROM users WHERE id = $1', [req.params.id]);
        const u = uq.rows[0];
        if (u) {
          await notifyUser(req.params.id, {
            title: '❌ Заявка на регистрацию отклонена',
            body: 'К сожалению, ваша заявка на регистрацию в Ларчике отклонена. Если считаете это ошибкой — свяжитесь с администратором.',
            kind: 'reg_rejected',
            email: true
          });
          await notifyAdmins({ title: '❌ Заявка на регистрацию отклонена', body: `${u.name || 'Без имени'}${u.email ? `, ${u.email}` : ''} — заявка отклонена, пользователь удалён.`, kind: 'reg_rejected_admin' });
        }
      } catch (e) {
        console.error('[NOTIFY ERROR] reject:', e.message);
      }

      const result = await client.query('DELETE FROM users WHERE id = $1 RETURNING id', [req.params.id]);
      
      if (result.rowCount === 0) {
        return res.status(404).json({ success: false, error: 'Пользователь не найден' });
      }

      res.json({ success: true, message: 'Пользователь отклонён и удалён' });
    } catch (err) {
      console.error('[POST /api/admin/users/:id/reject] Error:', err.message);
      res.status(500).json({ success: false, error: 'Ошибка сервера' });
    }
  });
  
  /**
   * PUT /api/admin/users/:id/roles — изменить роли
   */
  router.put('/:id/roles', async (req, res) => {
    const { id } = req.params;
    const { roles = [] } = req.body;
    
    const invalidRoles = roles.filter(r => !SUPPORTED_ROLES.includes(r));
    if (invalidRoles.length > 0) {
      return res.status(400).json({ success: false, error: 'Невалидные роли: ' + invalidRoles.join(', ') });
    }
    
    try {
      const client = await connectDB();
      
      await client.query('BEGIN');
      await client.query('DELETE FROM user_roles WHERE user_id = $1', [id]);
      
      for (const role of roles) {
        await client.query(
          'INSERT INTO user_roles (user_id, role) VALUES ($1, $2)',
          [id, role]
        );
      }
      
      // 👈 АВТОМАТИЧЕСКАЯ ВЫДАЧА VISITOR
      if (roles.includes('appointments')) {
        const specCheck = await client.query(
          `SELECT * FROM appt_master_specializations WHERE master_id = $1 AND specialization_code = 'visitor'`,
          [id]
        );
        if (specCheck.rowCount === 0) {
          await client.query(
            `INSERT INTO appt_master_specializations (master_id, specialization_code) VALUES ($1, 'visitor')`,
            [id]
          );
        }
        // 👈 Создаем дефолтную настройку уведомлений, если её еще нет
        await client.query(
          `INSERT INTO user_settings (user_id, key, value) 
          VALUES ($1, 'notification_lead_minutes', '60') 
          ON CONFLICT (user_id, key) DO NOTHING`,
          [id]
        );
      }

      await client.query('COMMIT');
      
      res.json({ success: true, message: 'Роли обновлены' });
    } catch (err) {
      console.error('[PUT /api/admin/users/:id/roles] Error:', err.message);
      res.status(500).json({ success: false, error: 'Ошибка сервера' });
    }
  });
  
  /**
   * POST /api/admin/users/:id/reset-password — сбросить пароль
   */
  router.post('/:id/reset-password', async (req, res) => {
    const { id } = req.params;
    const { newPassword } = req.body;
    
    if (!newPassword || newPassword.length < 8) {
      return res.status(400).json({ success: false, error: 'Пароль должен быть минимум 8 символов' });
    }
    
    try {
      const client = await connectDB();
      const hash = await hashPassword(newPassword);
      
      const result = await client.query(
        'UPDATE users SET password_hash = $1, must_change_password = true, updated_at = NOW() WHERE id = $2 RETURNING id',
        [hash, id]
      );
      
      if (result.rowCount === 0) {
        return res.status(404).json({ success: false, error: 'Пользователь не найден' });
      }
      
      // Удаляем все сессии (разлогиниваем)
      await client.query('DELETE FROM user_sessions WHERE user_id = $1', [id]);
      
      res.json({ success: true, message: 'Пароль сброшен' });
    } catch (err) {
      console.error('[POST /api/admin/users/:id/reset-password] Error:', err.message);
      res.status(500).json({ success: false, error: 'Ошибка сервера' });
    }
  });
  
  /**
   * DELETE /api/admin/users/:id — удалить пользователя
   */
  router.delete('/:id', async (req, res) => {
    try {
      const client = await connectDB();
      const result = await client.query('DELETE FROM users WHERE id = $1 RETURNING id', [req.params.id]);
      
      if (result.rowCount === 0) {
        return res.status(404).json({ success: false, error: 'Пользователь не найден' });
      }
      
      res.json({ success: true, message: 'Пользователь удалён' });
    } catch (err) {
      console.error('[DELETE /api/admin/users/:id] Error:', err.message);
      res.status(500).json({ success: false, error: 'Ошибка сервера' });
    }
  });
  
    /**
   * GET /api/admin/users/:id/activity — детальный отчет об активности
   */
  router.get('/:id/activity', async (req, res) => {
    const { id } = req.params;
    const client = await connectDB();

    try {
      // 1. Основная инфа о юзере и последний логин
      const userRes = await client.query(
        'SELECT name, phone, avatar_url, last_login_at, created_at FROM users WHERE id = $1', 
        [id]
      );
      if (userRes.rowCount === 0) return res.status(404).json({ success: false, error: 'Пользователь не найден' });
      
      // 2. Специализации
      const specsRes = await client.query(
        `SELECT s.name FROM appt_master_specializations ms
         JOIN appt_specializations s ON s.code = ms.specialization_code
         WHERE ms.master_id = $1`, [id]
      );

      // 3. Услуги (сгруппированные по специализациям)
      const servRes = await client.query(
        `SELECT specialization_code, COUNT(*) as count 
         FROM appt_services WHERE master_id = $1 
         GROUP BY specialization_code`, [id]
      );

      // 4. Клиенты: общее кол-во, первый/последний, и источники
      const clientsRes = await client.query(
        `SELECT 
           COUNT(*) as total,
           MIN(created_at) as first_client,
           MAX(created_at) as last_client
         FROM appt_clients WHERE master_id = $1`, [id]
      );
      
      const sourcesRes = await client.query(
        `SELECT COALESCE(src.name, 'Не указан') as source_name, COUNT(c.id) as count
         FROM appt_clients c
         LEFT JOIN appt_sources src ON src.id = c.source_id
         WHERE c.master_id = $1
         GROUP BY src.name`, [id]
      );

      // 5. Приёмы по статусам
      const apptsRes = await client.query(
        `SELECT status, COUNT(*) as count 
         FROM appointments WHERE master_id = $1 
         GROUP BY status`, [id]
      );

      // 6. Логи авторизации (последние 10)
      const authLogsRes = await client.query(
        `SELECT action, status, created_at, ip_address, details 
         FROM auth_logs WHERE phone = $1 
         ORDER BY created_at DESC LIMIT 10`, [userRes.rows[0].phone]
      );

      // 7. Сессии (последние 5)
      const sessionsRes = await client.query(
        `SELECT user_agent, ip_address, created_at, expires_at 
         FROM user_sessions WHERE user_id = $1 
         ORDER BY created_at DESC LIMIT 5`, [id]
      );

      // 9. user_settings
      let settings = null;
      try {
        const settingsRes = await client.query(
          `SELECT * FROM user_settings WHERE user_id = $1`, [id]
        );
        if (settingsRes.rowCount > 0) settings = settingsRes.rows[0];
      } catch (e) {
        console.log('Таблица user_settings не найдена');
      }

      // 10. Последние 10 уведомлений
      const notificationsRes = await client.query(
        `SELECT channel, kind, status, text, created_at 
         FROM appt_notifications 
         WHERE user_id = $1 
         ORDER BY created_at DESC 
         LIMIT 10`, [id]
      );

      res.json({
        success: true,
        data: {
          user: userRes.rows[0],
          specs: specsRes.rows.map(r => r.name),
          services: servRes.rows,
          clients: {
            ...clientsRes.rows[0],
            sources: sourcesRes.rows
          },
          appointments: apptsRes.rows,
          authLogs: authLogsRes.rows,
          sessions: sessionsRes.rows,
          notifications: notificationsRes.rows,
          demoRequests,
          settings
        }
      });
    } catch (error) {
      console.error('[ERROR] GET /api/admin/users/:id/activity:', error.message);
      res.status(500).json({ success: false, error: error.message });
    }
  });


module.exports = router;