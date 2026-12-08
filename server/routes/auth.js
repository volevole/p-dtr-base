// server/routes/auth.js
const express = require('express');
const router = express.Router();
const { connectDB } = require('../db');
const rateLimit = require('express-rate-limit');
const crypto = require('crypto');
const { 
  hashPassword, verifyPassword, 
  generateAccessToken, generateRefreshToken, 
  verifyToken, hashRefreshToken, verifyRefreshToken 
} = require('../auth');
const { requireAuth } = require('../middleware/auth');
const { sendPushToUser, notifyAdmins, sendEmail } = require('../services/notifications');

// Rate limit для входа: 5 НЕУДАЧНЫХ попыток за 15 минут на IP.
// Учитываем только 401 (неверный телефон/пароль). Ошибки сервера (500/503 —
// нет связи с БД и т.п.) не считаются: человек не должен ловить бан из-за
// упавшего сервера. Успешные входы тоже не считаются — счётчик брутфорса
// по auth_logs работает независимо.
const failedLoginsByIp = new Map(); // ip -> { count, resetAt }

const loginLimiter = (req, res, next) => {
  const key = req.ip || req.connection?.remoteAddress || 'unknown';
  const now = Date.now();
  const WINDOW = 15 * 60 * 1000;
  const MAX = 5;

  // Чистим устаревшие записи, чтобы Map не рос бесконечно
  if (failedLoginsByIp.size > 500) {
    for (const [k, v] of failedLoginsByIp) {
      if (now >= v.resetAt) failedLoginsByIp.delete(k);
    }
  }

  const entry = failedLoginsByIp.get(key);
  if (entry && entry.count >= MAX && now < entry.resetAt) {
    // Оповещаем админов один раз на окно (15 мин): флаг в записи Map,
    // после resetAt счётчик и флаг обнулятся вместе
    if (!entry.notified) {
      entry.notified = true;
      notifyAdmins({ title: '🚨 Брутфорс: лимит попыток входа с IP', body: `Более ${MAX} неудачных входов за 15 мин с IP ${key}. Блокировка ещё на ${Math.ceil((entry.resetAt - now) / 60000)} мин.`, kind: 'bruteforce_ip' }).catch(() => {});
    }
    const mins = Math.max(1, Math.ceil((entry.resetAt - now) / 60000));
    return res.status(429).json({
      success: false,
      error: `Слишком много попыток входа. Попробуйте через ${mins} мин.`
    });
  }

  // Счётчик инкрементируем по факту ответа — и только на 401
  res.on('finish', () => {
    if (res.statusCode === 401) {
      let e = failedLoginsByIp.get(key);
      if (!e || now >= e.resetAt) e = { count: 0, resetAt: now + WINDOW };
      e.count++;
      failedLoginsByIp.set(key, e);
    }
  });

  next();
};


// Rate limit для регистрации: 3 НЕУДАЧНЫХ заявки за 1 час на IP.
// Считаем только 400 (ошибки формы: телефон занят, короткий пароль) —
// это осмысленные попытки. Ошибки сервера (500/503 — БД и т.п.) и успешные
// заявки не считаются: честный пользователь не должен попасть в бан из-за
// лежащего сервера.
const failedRegistersByIp = new Map(); // ip -> { count, resetAt }

const registerLimiter = (req, res, next) => {
  const key = req.ip || req.connection?.remoteAddress || 'unknown';
  const now = Date.now();
  const WINDOW = 60 * 60 * 1000;
  const MAX = 3;

  // Чистим устаревшие записи
  if (failedRegistersByIp.size > 500) {
    for (const [k, v] of failedRegistersByIp) {
      if (now >= v.resetAt) failedRegistersByIp.delete(k);
    }
  }

  const entry = failedRegistersByIp.get(key);
  if (entry && entry.count >= MAX && now < entry.resetAt) {
    const mins = Math.max(1, Math.ceil((entry.resetAt - now) / 60000));
    return res.status(429).json({
      success: false,
      error: `Слишком много попыток регистрации. Попробуйте через ${mins} мин.`
    });
  }

  // Инкремент по факту ответа — и только на 400
  res.on('finish', () => {
    if (res.statusCode === 400) {
      let e = failedRegistersByIp.get(key);
      if (!e || now >= e.resetAt) e = { count: 0, resetAt: now + WINDOW };
      e.count++;
      failedRegistersByIp.set(key, e);
    }
  });

  next();
};

/**
 * POST /api/auth/register — регистрация
 */

  router.post('/register', registerLimiter, async (req, res) => {
    const { phone, password, name, email } = req.body;
    
    // Валидация
    if (!phone || !password || !name) {
      return res.status(400).json({ success: false, error: 'Телефон, пароль и имя обязательны' });
    }
    
    if (password.length < 8) {
      return res.status(400).json({ success: false, error: 'Пароль должен быть минимум 8 символов' });
    }
    
    // Нормализация телефона
    const normalizedPhone = phone.replace(/[\s\-()]/g, '');
    
    try {
      const client = await connectDB();
      
      // Проверка, что телефон не занят
      const existing = await client.query('SELECT id FROM users WHERE phone = $1', [normalizedPhone]);
      if (existing.rowCount > 0) {
        return res.status(400).json({ success: false, error: 'Этот телефон уже зарегистрирован' });
      }
      
      // Хешируем пароль
      const passwordHash = await hashPassword(password);
      
      // Создаём пользователя (is_active = false — ожидает подтверждения)
      const result = await client.query(
        `INSERT INTO users (phone, password_hash, name, email, is_active) 
         VALUES ($1, $2, $3, $4, false) 
         RETURNING id, phone, name, email, created_at`,
        [normalizedPhone, passwordHash, name, email || null]
      );
      
      // Email юзеру сразу, по факту заявки — не дожидаясь одобрения админом
      // (текст повторяет экран «✅ Заявка отправлена» на фронте)
      try {
        if (result.rows[0].email) {
          await sendEmail(
            result.rows[0].email,
            '✅ Заявка на регистрацию принята',
            `Здравствуйте, ${name}!\n\n` +
            `Ваша заявка на регистрацию в Ларчике принята и ожидает подтверждения администратора.\n\n` +
            `Как только администратор подтвердит заявку, уведомление придёт на этот адрес — после этого можно будет войти.\n\n` +
            `С уважением,\nкоманда Ларчика`
          );
        }
      } catch (e) {
        console.error('[NOTIFY ERROR] register:', e.message);
      }

      res.json({
        success: true,
        message: 'Регистрация отправлена. Дождитесь подтверждения администратора.',
        user: result.rows[0]
      });
    } catch (err) {
      console.error('[POST /api/auth/register] Error:', err.message);
      // 503 — временная недоступность (БД и т.п.), лимитер такие ответы не считает
      res.status(503).json({ success: false, error: 'Сервис временно недоступен. Попробуйте позже.' });
    }
  });
  
    /**
   * POST /api/auth/login — вход
   */
    router.post('/login', loginLimiter, async (req, res) => {
        const { phone, password, rememberMe } = req.body;
        const ipAddress = req.ip || req.connection.remoteAddress;
        const userAgent = req.headers['user-agent'] || null;
        const deviceId = req.body.deviceId || null; // 👈 Ждем отпечаток устройства с фронта

        if (!phone || !password) {
        return res.status(400).json({ success: false, error: 'Телефон и пароль обязательны' });
        }
        
        const normalizedPhone = phone.replace(/[\s\-()]/g, '');
        
        try {
        const client = await connectDB();
        
        // 👈 ПРОВЕРКА НА БРУТФОРС
        let captchaRequired = false;

        if (deviceId) {
            const recentFails = await client.query(
            `SELECT COUNT(*) FROM auth_logs 
            WHERE device_id = $1 
                AND action = 'login_fail' 
                AND created_at > NOW() - INTERVAL '30 minutes'`,
            [deviceId]
            );

            const failCount = parseInt(recentFails.rows[0].count);

            if (failCount >= 10) {
            // Логируем блокировку
            await client.query(
                `INSERT INTO auth_logs (phone, device_id, ip_address, user_agent, action, status, details) 
                VALUES ($1, $2, $3, $4, 'login_blocked', 'blocked', 'too_many_attempts')`,
                [phone, deviceId, ipAddress, userAgent]
            );

            // Оповещаем админов один раз на серию: только что вставленный лог
            // тоже попадает в выборку, поэтому «первая блокировка» = их не больше одной
            try {
                const dupBlock = await client.query(
                `SELECT 1 FROM auth_logs
                 WHERE device_id = $1 AND action = 'login_blocked'
                   AND created_at > NOW() - INTERVAL '30 minutes' LIMIT 2`,
                [deviceId]
                );
                if (dupBlock.rowCount <= 1) {
                await notifyAdmins({ title: '🚨 Брутфорс: устройство заблокировано', body: `${failCount} неудачных входов за 30 мин. Устройство ${deviceId}, IP ${ipAddress}, телефон: ${phone || '—'}`, kind: 'bruteforce_device' });
                }
            } catch (e) {
                console.error('[NOTIFY ERROR] bruteforce device:', e.message);
            }

            return res.status(429).json({ 
                success: false, 
                error: 'Слишком много неудачных попыток входа. Ваше устройство заблокировано на 30 минут.' 
            });
            }

            if (failCount >= 3) {
            captchaRequired = true;
            }
        }


        // Ищем пользователя
        const result = await client.query(
            'SELECT id, phone, name, email, password_hash, is_active, must_change_password, banned_until, ban_reason_public FROM users WHERE phone = $1',
            [normalizedPhone]
        );

        // 👈 ЛОГИРОВАНИЕ: Пользователь не найден
        if (result.rowCount === 0) {
            await client.query(
            `INSERT INTO auth_logs (phone, device_id, ip_address, user_agent, action, status, details) 
            VALUES ($1, $2, $3, $4, 'login_fail', 'fail', 'phone_not_found')`,
            [normalizedPhone, deviceId, ipAddress, userAgent]
            );
            return res.status(401).json({ success: false, error: 'Неверный телефон или пароль' });
        }
        
        const user = result.rows[0];
        
        // 👈 ПРОВЕРКА БАНА
        if (user.banned_until && new Date(user.banned_until) > new Date()) {
            await client.query(
            `INSERT INTO auth_logs (phone, device_id, ip_address, user_agent, action, status) 
            VALUES ($1, $2, $3, $4, 'login_banned', 'blocked')`,
            [normalizedPhone, deviceId, ipAddress, userAgent]
            );
            return res.status(403).json({ 
            success: false, 
            error: user.ban_reason_public || 'Ваш аккаунт временно заблокирован' 
            });
        }

        if (!user.is_active) {
            await client.query(
            `INSERT INTO auth_logs (phone, device_id, ip_address, user_agent, action, status) 
            VALUES ($1, $2, $3, $4, 'login_inactive', 'fail')`,
            [normalizedPhone, deviceId, ipAddress, userAgent]
            );
            return res.status(403).json({ success: false, error: 'Учётная запись ожидает подтверждения администратора' });
        }
        
        // Проверяем пароль
        const isValid = await verifyPassword(password, user.password_hash);
        
        // 👈 ЛОГИРОВАНИЕ: Неверный пароль
        if (!isValid) {
            await client.query(
            `INSERT INTO auth_logs (phone, device_id, ip_address, user_agent, action, status, details) 
            VALUES ($1, $2, $3, $4, 'login_fail', 'fail', 'wrong_password')`,
            [normalizedPhone, deviceId, ipAddress, userAgent]
            );
            return res.status(401).json({ success: false, error: 'Неверный телефон или пароль' });
        }
        
        // 👈 ЛОГИРОВАНИЕ: Успешный вход
        await client.query(
            `INSERT INTO auth_logs (phone, device_id, ip_address, user_agent, action, status) 
            VALUES ($1, $2, $3, $4, 'login_success', 'success')`,
            [normalizedPhone, deviceId, ipAddress, userAgent]
        );

        // Загружаем роли
        const rolesResult = await client.query('SELECT role FROM user_roles WHERE user_id = $1', [user.id]);
        const roles = rolesResult.rows.map(r => r.role);
        
        // Генерируем токены
        const accessToken = generateAccessToken(user);
        const refreshToken = generateRefreshToken(user, rememberMe);
        
        // Сохраняем refreshToken в БД (хеш)
        const refreshHash = await hashRefreshToken(refreshToken);
        const expiresAt = new Date(Date.now() + (rememberMe ? 30 : 1) * 24 * 60 * 60 * 1000);
        
        await client.query(
            `INSERT INTO user_sessions (user_id, refresh_token_hash, user_agent, ip_address, expires_at) 
            VALUES ($1, $2, $3, $4, $5)`,
            [user.id, refreshHash, userAgent, ipAddress, expiresAt]
        );
        
        // 👈 ДОБАВЬ ЭТОТ ЛОГ
        // console.log('--- DEBUG LOGIN ---');
        // console.log('Device ID из req.body:', req.body.deviceId);
        // console.log('Device ID (переменная):', deviceId);
        // console.log('User ID:', user.id);

        // Обновляем last_login_at и device_id (если он передан)
        if (deviceId) {
            await client.query(
                'UPDATE users SET last_login_at = NOW(), device_id = $1 WHERE id = $2', 
                [deviceId, user.id]
            );
            // 👈 Делаем отдельный SELECT, чтобы проверить, что записалось
            const checkRes = await client.query('SELECT device_id FROM users WHERE id = $1', [user.id]);
            console.log('✅ Обновление прошло. В БД теперь device_id:', checkRes.rows[0].device_id);
        } else {
            // Без deviceId обновляем только last_login_at ($1 — единственный параметр,
            // раньше стояло $2 и запрос падал с "cannot determine type of parameter")
            await client.query(
                'UPDATE users SET last_login_at = NOW() WHERE id = $1', 
                [user.id]
            );
            console.log('⚠️ Device ID пустой, обновлен только last_login_at');
        }
        
        // Устанавливаем cookies
        const cookieOptions = {
            httpOnly: true,
            secure: process.env.COOKIE_SECURE === 'true',
            sameSite: 'strict',
            domain: process.env.COOKIE_DOMAIN || undefined
        };
        
        res.cookie('accessToken', accessToken, {
            ...cookieOptions,
            maxAge: 24 * 60 * 60 * 1000  // 24 часа
        });
        
        res.cookie('refreshToken', refreshToken, {
            ...cookieOptions,
            maxAge: (rememberMe ? 30 : 1) * 24 * 60 * 60 * 1000,
            path: '/api/auth/refresh'
        });
        
        res.json({
            success: true,
            user: {
            id: user.id,
            phone: user.phone,
            name: user.name,
            email: user.email,
            roles: roles,
            mustChangePassword: user.must_change_password
            },
            captchaRequired // 👈 Отдаем на фронт
        });
        } catch (err) {
        console.error('[POST /api/auth/login] Error:', err.message);
        // 503 — временная недоступность (БД и т.п.), а не вина пользователя:
        // лимитер такие ответы не считает
        res.status(503).json({ success: false, error: 'Сервис временно недоступен. Попробуйте позже.' });
        }
    });
  
  /**
   * POST /api/auth/logout — выход
   */
  router.post('/logout', async (req, res) => {
    try {
      const refreshToken = req.cookies?.refreshToken;
      if (refreshToken) {
        // Удаляем сессию из БД
        const payload = verifyToken(refreshToken);
        if (payload) {
          const client = await connectDB();
          await client.query('DELETE FROM user_sessions WHERE user_id = $1', [payload.id]);
        }
      }
      
      res.clearCookie('accessToken', { path: '/' });
      res.clearCookie('refreshToken', { path: '/api/auth/refresh' });
      
      res.json({ success: true, message: 'Вы вышли из системы' });
    } catch (err) {
      console.error('[POST /api/auth/logout] Error:', err.message);
      res.status(500).json({ success: false, error: 'Ошибка сервера' });
    }
  });
  
  /**
   * POST /api/auth/refresh — обновление accessToken
   */
  router.post('/refresh', async (req, res) => {
    try {
      const refreshToken = req.cookies?.refreshToken;
      if (!refreshToken) {
        return res.status(401).json({ success: false, error: 'Нет refresh token' });
      }
      
      const payload = verifyToken(refreshToken);
      if (!payload || payload.type !== 'refresh') {
        return res.status(401).json({ success: false, error: 'Невалидный refresh token' });
      }
      
      const client = await connectDB();
      
      // Проверяем, что сессия есть в БД
      const sessions = await client.query(
        'SELECT * FROM user_sessions WHERE user_id = $1 AND expires_at > NOW()',
        [payload.id]
      );
      
      let validSession = null;
      for (const session of sessions.rows) {
        if (await verifyRefreshToken(refreshToken, session.refresh_token_hash)) {
          validSession = session;
          break;
        }
      }
      
      if (!validSession) {
        return res.status(401).json({ success: false, error: 'Сессия не найдена или истекла' });
      }
      
      // Загружаем пользователя
      const userResult = await client.query(
        'SELECT id, phone, name, email, is_active FROM users WHERE id = $1',
        [payload.id]
      );
      
      if (userResult.rowCount === 0 || !userResult.rows[0].is_active) {
        return res.status(401).json({ success: false, error: 'Пользователь неактивен' });
      }
      
      // Новый accessToken
      const newAccessToken = generateAccessToken(userResult.rows[0]);
      
      res.cookie('accessToken', newAccessToken, {
        httpOnly: true,
        secure: process.env.COOKIE_SECURE === 'true',
        sameSite: 'strict',
        domain: process.env.COOKIE_DOMAIN || undefined,
        maxAge: 24 * 60 * 60 * 1000
      });
      
      res.json({ success: true });
    } catch (err) {
      console.error('[POST /api/auth/refresh] Error:', err.message);
      res.status(500).json({ success: false, error: 'Ошибка сервера' });
    }
  });
  
   /**
   * GET /api/auth/me — текущий пользователь
   */
  router.get('/me', requireAuth, async (req, res) => {
    try {
      const client = await connectDB();
      
      // 👈 Получаем специализации пользователя
      const specsRes = await client.query(
        'SELECT specialization_code FROM appt_master_specializations WHERE master_id = $1',
        [req.user.id]
      );
      const specs = specsRes.rows.map(r => r.specialization_code);
      
      // 👈 Вычисляем режим: если есть только visitor (и больше ничего) или список пуст
      const isVisitorMode = specs.length === 0 || (specs.length === 1 && specs[0] === 'visitor');

      res.json({
        success: true,
        user: {
          id: req.user.id,
          phone: req.user.phone,
          name: req.user.name,
          email: req.user.email,
          avatar_url: req.user.avatar_url,
          roles: req.user.roles,
          specializations: specs, // 👈 Отдаем массив специализаций
          isVisitorMode: isVisitorMode // 👈 Отдаем флаг
        }
      });
    } catch (error) {
      console.error('[ERROR] GET /api/auth/me:', error.message);
      res.status(500).json({ success: false, error: error.message });
    }
  });
  

  /**
   * PUT /api/auth/password — смена пароля текущего пользователя
   */
  router.put('/password', requireAuth, async (req, res) => {
    const { oldPassword, newPassword } = req.body;
    const client = await connectDB();

    if (!oldPassword || !newPassword) {
      return res.status(400).json({ success: false, error: 'Введите старый и новый пароль' });
    }

    if (newPassword.length < 8) {
      return res.status(400).json({ success: false, error: 'Новый пароль должен быть не менее 8 символов' });
    }

    try {
      // 1. Получаем текущий хеш пароля
      const userResult = await client.query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
      if (userResult.rowCount === 0) {
        return res.status(404).json({ success: false, error: 'Пользователь не найден' });
      }

      const currentHash = userResult.rows[0].password_hash;

      // 2. Проверяем старый пароль
      const isValid = await verifyPassword(oldPassword, currentHash);
      if (!isValid) {
        return res.status(400).json({ success: false, error: 'Неверный текущий пароль' });
      }

      // 3. Хешируем новый
      const newHash = await hashPassword(newPassword);

      // 4. Обновляем в БД (и снимаем флаг must_change_password)
      await client.query(
        'UPDATE users SET password_hash = $1, must_change_password = false, updated_at = NOW() WHERE id = $2',
        [newHash, req.user.id]
      );

      res.json({ success: true, message: 'Пароль успешно изменен' });
    } catch (error) {
      console.error('[ERROR] PUT /api/auth/password:', error.message);
      res.status(500).json({ success: false, error: 'Ошибка сервера при смене пароля' });
    }
  });

// POST /api/auth/push/subscribe — сохранить подписку на пуши
router.post('/push/subscribe', requireAuth, async (req, res) => {
  const { subscription } = req.body;
  const userAgent = req.headers['user-agent'] || null;
  const ipAddress = req.headers['x-forwarded-for'] || req.socket.remoteAddress;
  const deviceId = req.user?.device_id || null; // 👈 вот этой строки не хватало
  const client = await connectDB();

  if (!subscription) return res.status(400).json({ success: false, error: 'Нет данных подписки' });

  try {
    // Дедупликация по endpoint: у одного устройства endpoint один и тот же,
    // даже если ключи шифрования перегенерированы. Обновляем user_agent и JSON.
    await client.query(
      `INSERT INTO appt_push_subscriptions (user_id, subscription, user_agent)
       VALUES ($1, $2, $3)
       ON CONFLICT ((subscription->>'endpoint')) DO UPDATE
         SET user_agent   = EXCLUDED.user_agent,
             subscription = EXCLUDED.subscription`,
      [req.user.id, subscription, userAgent]
    );

    await client.query(
      `INSERT INTO auth_logs (phone, device_id, ip_address, user_agent, action, status, details)
      VALUES ($1, $2, $3, $4, 'push_subscribed', 'success', $5)`,
      [req.user.phone, deviceId, ipAddress, userAgent,
      JSON.stringify({ endpoint: subscription.endpoint })]
    );

    res.json({ success: true, message: 'Подписка сохранена' });
  } catch (error) {
    console.error('[ERROR] POST /api/auth/push/subscribe:', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});


// POST /api/auth/profile/max/generate-code — создать одноразовый код для привязки MAX-бота
router.post('/profile/max/generate-code', requireAuth, async (req, res) => {
  const client = await connectDB();
  const ipAddress = req.headers['x-forwarded-for'] || req.socket.remoteAddress;
  const userAgent = req.headers['user-agent'] || null;
  const deviceId = req.user?.device_id || null;

  try {
    await client.query(
      `UPDATE appt_max_link_codes SET used_at = NOW()
       WHERE user_id = $1 AND used_at IS NULL`,
      [req.user.id]
    );

    const code = crypto.randomBytes(4).toString('hex').toUpperCase();

    await client.query(
      `INSERT INTO appt_max_link_codes (code, user_id, expires_at)
       VALUES ($1, $2, NOW() + INTERVAL '10 minutes')`,
      [code, req.user.id]
    );

    // Лог: сгенерирован код привязки MAX
    await client.query(
      `INSERT INTO auth_logs (phone, device_id, ip_address, user_agent, action, status, details)
       VALUES ($1, $2, $3, $4, 'max_code_generated', 'success', $5)`,
      [req.user.phone, deviceId, ipAddress, userAgent, `code_expires_in_10min`]
    );

    res.json({ success: true, data: { code } });
  } catch (error) {
    console.error('[ERROR] POST /api/auth/profile/max/generate-code:', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});


// PUT /api/auth/profile/max/unlink — отвязать MAX-бота от аккаунта
router.put('/profile/max/unlink', requireAuth, async (req, res) => {
  const client = await connectDB();
  const ipAddress = req.headers['x-forwarded-for'] || req.socket.remoteAddress;
  const userAgent = req.headers['user-agent'] || null;
  const deviceId = req.user?.device_id || null;

  try {
    const result = await client.query(
      `UPDATE users
       SET max_user_id = NULL, updated_at = NOW()
       WHERE id = $1`,
      [req.user.id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, error: 'Пользователь не найден' });
    }

    await client.query(
      `INSERT INTO auth_logs (phone, device_id, ip_address, user_agent, action, status, details)
       VALUES ($1, $2, $3, $4, 'max_unlinked', 'success', $5)`,
      [req.user.phone, deviceId, ipAddress, userAgent, null]
    );

    res.json({ success: true, message: 'MAX отвязан' });
  } catch (error) {
    console.error('[ERROR] PUT /api/auth/profile/max/unlink:', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});


// DELETE /api/auth/profile/push/:id — удалить подписку на пуши (конкретное устройство)
router.delete('/profile/push/:id', requireAuth, async (req, res) => {
  const client = await connectDB();
  const ipAddress = req.headers['x-forwarded-for'] || req.socket.remoteAddress;
  const userAgent = req.headers['user-agent'] || null;
  const deviceId = req.user?.device_id || null;

  try {
    const result = await client.query(
      `DELETE FROM appt_push_subscriptions
       WHERE id = $1 AND user_id = $2`,
      [req.params.id, req.user.id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, error: 'Подписка не найдена' });
    }

    await client.query(
      `INSERT INTO auth_logs (phone, device_id, ip_address, user_agent, action, status, details)
       VALUES ($1, $2, $3, $4, 'push_unsubscribed', 'success', $5)`,
      [req.user.phone, deviceId, ipAddress, userAgent, `sub_id: ${req.params.id}`]
    );

    res.json({ success: true, message: 'Подписка удалена' });
  } catch (error) {
    console.error('[ERROR] DELETE /api/auth/profile/push/:id:', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});




  
  /**
   * post тестовый эндпоинт, который вручную отправит пуш на твой ID.
   */ 
router.post('/test-push', async (req, res) => {
  const { userId } = req.body;
  
  try {
    await sendPushToUser(userId, {
      title: 'Тестовое уведомление',
      body: 'Если ты это видишь, значит пуши работают!',
      url: '/larchik/appointments'
    });
    res.json({ success: true, message: 'Пуш отправлен' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/auth/server-ip — получить IP сервера
router.get('/server-ip', async (req, res) => {
  try {
    const response = await fetch('https://ifconfig.me/all.json');
    const data = await response.json();
    res.json({ success: true, ip: data.ip_addr });
  } catch (error) {
    console.error('Ошибка получения IP сервера:', error.message);
    // Если fetch не работает, пробуем через встроенный модуль https
    try {
      const https = require('https');
      https.get('https://ipinfo.io/json', (resp) => {
        let data = '';
        resp.on('data', (chunk) => { data += chunk; });
        resp.on('end', () => {
          try {
            const parsed = JSON.parse(data);
            res.json({ success: true, ip: parsed.ip });
          } catch (e) {
            res.json({ success: false, ip: 'Не удалось определить' });
          }
        });
      }).on('error', (err) => {
        res.json({ success: false, ip: 'Не удалось определить' });
      });
    } catch (e) {
      res.json({ success: false, ip: 'Не удалось определить' });
    }
  }
});

// 👈 Эндпоинт для приема сообщений от MAX
const { handleMaxWebhook } = require('../services/maxBot');
router.post('/max/webhook', handleMaxWebhook);

module.exports = router;