// server/services/notifications.js
const webpush = require('web-push');
const cron = require('node-cron');
const nodemailer = require('nodemailer');
const { connectDB } = require('../db');
const { sendMaxMessage, logNotification } = require('./maxBot');
// const { sendTelegramNotification } = require('./telegramBot'); // пока не активируем

// Настраиваем web-push
webpush.setVapidDetails(
  process.env.VAPID_SUBJECT || 'mailto:admin@example.com',
  process.env.VAPID_PUBLIC_KEY,
  process.env.VAPID_PRIVATE_KEY
);

const TZ = 'Europe/Moscow';
const timeStr = (d) => d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: TZ });

// --- Email (SMTP) ---
// Без SMTP_USER в .env транспорт не создаётся и email тихо пропускается
const mailTransporter = process.env.SMTP_USER
  ? nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.yandex.ru',
      port: Number(process.env.SMTP_PORT) || 465,
      secure: (Number(process.env.SMTP_PORT) || 465) === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
    })
  : null;

console.log(mailTransporter
  ? `✅ [EMAIL INIT] Транспортёр создан: ${process.env.SMTP_HOST || 'smtp.yandex.ru'}, отправитель ${process.env.SMTP_USER}`
  : '🔕 [EMAIL INIT] SMTP не настроен — почтовый канал отключён (SMTP_USER нет в .env)');


const sendEmail = async (to, subject, text) => {
  if (!mailTransporter) { console.log('⚠️ [EMAIL] пропущено: SMTP не настроен (SMTP_USER нет в .env)'); return false; }
  if (!to) { console.log('⚠️ [EMAIL] пропущено: у получателя нет email'); return false; }
  //if (process.env.DISABLE_NOTIFICATIONS === 'true') { console.log('🔕 [EMAIL] пропущено: DISABLE_NOTIFICATIONS=true'); return false; }
  try {
    await mailTransporter.sendMail({
      from: `"Ларчик" <${process.env.SMTP_USER}>`,
      to,
      subject,
      text
    });
    console.log(`✅ [EMAIL] отправлено на ${to}`);
    return true;
  } catch (e) {
    console.error('❌ [EMAIL]', e.message);
    return false;
  }
};

// Проверка журнала: успешное оповещение с таким (user_id, kind, text) уже было?
const alreadySent = async (client, userId, kind, text) => {
  const r = await client.query(
    `SELECT 1 FROM appt_notifications WHERE user_id = $1 AND kind = $2 AND text = $3 AND status = 'sent' LIMIT 1`,
    [userId, kind, text]
  );
  return r.rowCount > 0;
};

// Функция отправки пуша с жестким таймаутом.  // --- FCM (web-push) ---
// Возвращает true, если хотя бы одна подписка приняла пуш.
const sendPushToUser = async (userId, payload, masterName = null) => {
  console.log(`🔵 [PUSH] Начинаем отправку пуша для пользователя ${userId} (${masterName || '—'})`);
  const client = await connectDB();
  let anySuccess = false;

  try {
    const result = await client.query('SELECT subscription FROM appt_push_subscriptions WHERE user_id = \$1', [userId]);
    console.log(`🔵 [PUSH] Найдено подписок: ${result.rowCount}`);

    if (result.rowCount === 0) {
      console.log('⚠️ [PUSH] Нет подписок для этого пользователя');
      return false;
    }

    for (const row of result.rows) {
      try {
        await Promise.race([
          webpush.sendNotification(row.subscription, JSON.stringify(payload)),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Таймаут 5 секунд: сервер не может достучаться до FCM/APNs')), 5000))
        ]);
        console.log(`✅ [PUSH] Пуш успешно отправлен для ${userId} (${masterName || '—'})`);
        anySuccess = true;
      } catch (error) {
        console.error('❌ [PUSH] Ошибка отправки пуша:', error.message);
        if (error.statusCode === 410 || error.statusCode === 404) {
          await client.query('DELETE FROM appt_push_subscriptions WHERE user_id = $1 AND subscription = $2', [userId, row.subscription]);
          console.log('🗑️ [PUSH] Удалена устаревшая подписка');
        }
      }
    }
  } catch (err) {
    console.error('❌ [PUSH] Ошибка в sendPushToUser:', err);
  } finally {
    console.log('🔵 [PUSH] Завершение функции sendPushToUser');
  }
  return anySuccess;
};

// 👈 ЗАПУСК CRON-ЗАДАЧИ (каждую минуту)
// Настройка напоминаний: за сколько минут до начала подготовки оповещать.
// Пока — константа «за час». Позже переедет в user_settings каждого мастера.
//const LEAD_MINUTES = [60];
const DEFAULT_LEAD_MINUTES = [60]; // запасной вариант


/// Человекочитаемая метка лида
const leadLabel = (m) => {
  if (m === 1440) return 'Через 24 часа';
  if (m === 360) return 'Через 6 часов';
  if (m === 60) return 'Через час';
  if (m === 30) return 'Через 30 минут';
  if (m === 15) return 'Через 15 минут';
  if (m === 5) return 'Через 5 минут';
  
  // На всякий случай для нестандартных значений
  if (m % 10 === 1 && m !== 11) return `Через ${m} минуту`;
  return `Через ${m} минут`;
};

// 👈 ЗАПУСК CRON-ЗАДАЧИ (каждую минуту)
const startNotificationCron = () => {
  // Уведомления — только на проде. Локально (NODE_ENV != production)
  // и при явном DISABLE_NOTIFICATIONS=true крон не стартует вовсе.
  if (process.env.NODE_ENV !== 'production' || process.env.DISABLE_NOTIFICATIONS === 'true') {
    console.log('🔕 [NOTIFY] Планировщик уведомлений отключён (не production или DISABLE_NOTIFICATIONS=true)');
    return;
  }

  cron.schedule('* * * * *', async () => {
    const DEBUG = process.env.NOTIFY_DEBUG === 'true';
    const client = await connectDB();
    try {
      // Сверка часов — раз в час (на минуте 00), чтобы не захламлять лог каждую минуту.
      // getMinutes() не зависит от смещения таймзоны, пока оно кратно часу (у нас +3) —
      // минута «00» наступает одновременно и по серверному времени, и по московскому
      if (new Date().getMinutes() === 0) {
        const nowInfo = await client.query("SELECT NOW()::text AS db_now, current_setting('TimeZone') AS db_tz");
        const jsNow = new Date().toLocaleString('ru-RU', { timeZone: TZ });
        console.log(`\n⏰ [NOTIFY] Сверка часов. JS: ${jsNow} | DB: ${nowInfo.rows[0].db_now} (tz: ${nowInfo.rows[0].db_tz})`);
      }
      // Для каждого «лида» (за 60, 15, 5 мин) считаем свой момент напоминания:
      // appointment_date - buffer_before - lead_minutes.
      // Сравниваем минуты через date_trunc, чтобы миллисекунды NOW() не съедали окно.
      // Окно догона: моменты, наступившие за последние 5 минут, тоже отправляем
      // (если сервер лежал или перезапускался). Дедупликация «5 минут» ниже
      // не даст задвоить те, что уже ушли в свой момент.
      const query = `
        SELECT
          a.id, a.appointment_date, a.buffer_before_minutes,
          a.duration_minutes, a.record_notes, a.master_id,
          u.max_user_id, u.telegram_chat_id, u.name AS master_name,
          n.lead_minutes,
          c.name AS client_name,
          s.name AS service_name,
          l.name AS location_name,
          -- 👈 Получаем массив специализаций мастера
          COALESCE(
            (SELECT array_agg(specialization_code) FROM appt_master_specializations WHERE master_id = u.id),
            '{}'
          ) AS specializations
        FROM appointments a
        JOIN users u ON u.id = a.master_id        
        JOIN LATERAL unnest(COALESCE(a.notification_lead_minutes, $1::int[])) AS n(lead_minutes) ON true
        LEFT JOIN appt_clients   c ON c.id = a.client_id
        LEFT JOIN appt_services  s ON s.id = a.service_id
        LEFT JOIN appt_locations l ON l.id = a.location_id
        WHERE a.status = 'scheduled'
          AND date_trunc('minute',
                a.appointment_date
                - COALESCE(a.buffer_before_minutes, 0) * interval '1 minute'
                - n.lead_minutes * interval '1 minute')
              BETWEEN date_trunc('minute', NOW()) - interval '5 minutes'
                  AND date_trunc('minute', NOW())
      `;

      const result = await client.query(query, [DEFAULT_LEAD_MINUTES]);
      console.log(`[NOTIFY] ${new Date().toLocaleTimeString('ru-RU')}: к отправке найдено приёмов: ${result.rowCount}`);

      if (DEBUG) {
        // Все запланированные приёмы в окне −1ч..+3ч с их моментами напоминания:
        // видно, какой лид должен сработать в какую минуту и почему тик его не взял
        const dbg = await client.query(`
          SELECT a.id, a.appointment_date::text AS appt, a.buffer_before_minutes,
                 a.notification_lead_minutes,
                 (a.appointment_date
                  - COALESCE(a.buffer_before_minutes, 0) * interval '1 minute'
                  - 60 * interval '1 minute')::text AS moment_60
          FROM appointments a
          WHERE a.status = 'scheduled'
            AND a.appointment_date BETWEEN NOW() - interval '1 hour' AND NOW() + interval '3 hours'
          ORDER BY a.appointment_date
        `);
        console.log(`[NOTIFY][DEBUG] Приёмы в окне −1ч..+3ч: ${dbg.rowCount}`);
        for (const r of dbg.rows) {
          console.log(`  • ${r.id.slice(0, 8)}: приём ${r.appt}, буфер ${r.buffer_before_minutes}, лиды в БД: ${JSON.stringify(r.notification_lead_minutes)}, момент(60): ${r.moment_60}`);
        }
      }

      for (const appt of result.rows) {
        // Правило повтора: шлём, только если по этому приёму и этому лиду
        // за последние 5 минут ещё не отправляли. Перенос приёма на новое время
        // даст новый момент напоминания — и если с прошлой отправки прошло
        // больше 5 минут, уведомление уйдёт заново.
        const recent = await client.query(
          `SELECT 1 FROM appt_notifications
            WHERE appointment_id = $1
              AND kind = 'appointment'
              AND lead_minutes = $2
              AND created_at > NOW() - interval '5 minutes'
            LIMIT 1`,
          [appt.id, appt.lead_minutes]
        );
        if (recent.rowCount > 0) {
          console.log(`[NOTIFY] Приём ${appt.id} (lead ${appt.lead_minutes} мин): отправка была в последние 5 минут — пропуск`);
          continue;
        }
        console.log(`[NOTIFY] Приём ${appt.id} (lead ${appt.lead_minutes} мин): момент наступил — отправляем (Макс: ${appt.max_user_id ? 'да' : 'нет'}, пуш: попробуем)`);

        // 👈 Вычисляем режим визитера
        const specs = appt.specializations || [];
        const isVisitorMode = specs.length === 0 || (specs.length === 1 && specs[0] === 'visitor');
        const eventWord = isVisitorMode ? 'событию' : 'приёму'; // Для склонения
        const eventWordNom = isVisitorMode ? 'событие' : 'приём';  

        const apptDate = new Date(appt.appointment_date);
        const prepDate = new Date(apptDate.getTime() - (appt.buffer_before_minutes || 0) * 60000);
        const when = leadLabel(appt.lead_minutes);

        // --- MAX ---
        if (appt.max_user_id) {
          // 1. Первая строка — превью в списке чатов: имя клиента или примечание
          let previewLine = '';
          if (appt.client_name) {
            previewLine = `**${appt.client_name}**`;
          } else if (appt.record_notes) {
            // 👈 Берем только первую строку из примечания (до первого \n)
            const firstLine = appt.record_notes.split('\n')[0];
            const notePreview = firstLine.length > 50
              ? firstLine.substring(0, 47) + '…'
              : firstLine;
            previewLine = `**${notePreview}**`;
          } else {
            previewLine = `${eventWordNom} в ${timeStr(apptDate)}`;
          }

          // 2. Полное сообщение в стиле карточки приёма
          const lines = [
            previewLine,
            `⏰ ${when} — подготовка к ${eventWord} (в ${timeStr(prepDate)}).`,
            ``,
            `${timeStr(apptDate)} — ${appt.service_name || 'Приём'} — ${appt.duration_minutes} мин`
          ];
          if (appt.location_name) lines.push(`📍 ${appt.location_name}`);
          if (appt.client_name && appt.record_notes) {
            lines.push(`📝 _${appt.record_notes}_`);
          }
          lines.push('', `[Открыть в Ларчике](https://react.c-e.ru/larchik/appointments/${appt.id})`);

          await sendMaxMessage(String(appt.max_user_id), lines.join('\n'), {
            kind: 'appointment',
            internalUserId: appt.master_id,
            appointmentId: appt.id,
            leadMinutes: appt.lead_minutes,
            masterName: appt.master_name
          });
        }

        // --- FCM (web-push) ---
                // --- FCM (web-push) ---
        const pushTitle = `${when} — подготовка к ${eventWord}`; // 👈 Используем eventWord  подготовка к приёму`;
        const pushBody = appt.client_name
          ? `${appt.client_name}${appt.service_name ? ' — ' + appt.service_name : ''}, в ${timeStr(apptDate)}`
          : (appt.record_notes || `${eventWordNom.charAt(0).toUpperCase() 
            + eventWordNom.slice(1)} в ${timeStr(apptDate)}`); // 👈 Используем eventWordNom  `Приём в

        const pushOk = await sendPushToUser(appt.master_id, {
          title: pushTitle,
          body: pushBody,
          url: `/larchik/appointments/${appt.id}`
        } , appt.master_name);

        await logNotification(client, {
          internalUserId: appt.master_id,
          channel: 'fcm',
          kind: 'appointment',
          appointmentId: appt.id,
          leadMinutes: appt.lead_minutes,
          text: `${pushTitle}: ${pushBody}`,
          status: pushOk ? 'sent' : 'failed',
          error: pushOk ? null : 'нет активных подписок или все не доставлены'
        });

        /* --- Telegram (пока не активируем) ---
        if (appt.telegram_chat_id) {
          const tgText = `<b>${when} — подготовка к приёму</b>\n\n${appt.client_name || appt.record_notes || ''}, в ${timeStr(apptDate)}\n\n<a href="https://react.c-e.ru/larchik/appointments/${appt.id}">Открыть в Ларчике</a>`;
          await sendTelegramNotification(appt.telegram_chat_id, tgText);
        }
        */

        // --- inApp (будущее) ---
      }
    } catch (error) {
      console.error('[CRON ERROR]', error.message);
    }
  });
};



// ────────── Админ-оповещения о заявках (регистрация, подписки) ──────────
// Однократные события — notifyUser/notifyAdmins из роутов.
// Напоминания о нерассмотренных заявках — startAdminAlertCron: расписание по возрасту
// заявки (0–5 мин каждую минуту, далее каждые 5 минут) без таблицы отметок

const SITE = 'https://react.c-e.ru';
// Куда ведёт ссылка из оповещений — страница управления пользователями.
// Если у неё другой путь — поправьте здесь
const ADMIN_USERS_URL = '/larchik/admin/users';

const getAdmins = async (client) => {
  const res = await client.query(
    `SELECT u.id, u.max_user_id, u.email, u.name
     FROM users u
     JOIN user_roles ur ON ur.user_id = u.id
     WHERE ur.role = 'admin'`
  );
  return res.rows;
};

// Возраст заявки в минутах, при котором пора напоминать
const dueForReminder = (ageMin) => ageMin <= 5 || (ageMin > 5 && (ageMin - 5) % 5 === 0);

// Доставка одному получателю: Макс (если есть max_user_id) + FCM-пуш
const deliverAlert = async (recipient, { title, body, url, kind, email, emailBody }) => {
  let ok = false;
  if (recipient.max_user_id) {
    try {
      const lines = [title, '', body];
      if (url) lines.push('', `[Открыть в Ларчике](${SITE}${url})`);
      await sendMaxMessage(String(recipient.max_user_id), lines.join('\n'), { kind, internalUserId: recipient.id });
      ok = true;
    } catch (e) {
      console.error('❌ [ALERT] Max:', e.message);
    }
  }
  const pushOk = await sendPushToUser(recipient.id, { title, body, url: url || '/' }, recipient.name);
  ok = ok || pushOk;
  // Email — только по явному флагу alert.email и если у получателя он есть.
  // Если передан emailBody — он и есть полный текст письма (ссылка внутри по {link}, ссылка снизу не дописывается)
  if (email && recipient.email) {
    const mailText = emailBody
      ? emailBody.replace(/\{link\}/g, `${SITE}${url || ''}`)
      : `${body}${url ? `\n\n${SITE}${url}` : ''}`;
    const mailOk = await sendEmail(recipient.email, title, mailText);
    ok = ok || mailOk;
  }
  return ok;
};

const logAlert = async (client, recipient, alert, ok) => {
  try {
    await logNotification(client, {
      internalUserId: recipient.id,
      channel: 'fcm',
      kind: alert.kind || 'admin_alert',
      appointmentId: null,
      leadMinutes: null,
      text: `${alert.title}: ${alert.body}`,
      status: ok ? 'sent' : 'failed',
      error: ok ? null : 'не доставлено ни в один канал'
    });
  } catch (e) {
    // Если в таблице notifications есть NOT NULL по appointment_id — лог упадёт,
    // но отправка к этому моменту уже прошла. Скажите — поправим
    console.error('[ALERT] log:', e.message);
  }
};

// Оповещение всем админам
const notifyAdmins = async (alert) => {
  const client = await connectDB();
  try {
    const admins = await getAdmins(client);
    for (const admin of admins) {
      const ok = await deliverAlert(admin, alert);
      await logAlert(client, admin, alert, ok);
    }
  } catch (e) {
    console.error('[ADMIN-ALERT ERROR]', e.message);
  }
};

// Оповещение конкретному пользователю
const notifyUser = async (userId, alert) => {
  const client = await connectDB();
  try {
    const u = await client.query('SELECT id, max_user_id, email, name FROM users WHERE id = $1', [userId]);
    if (u.rows.length === 0) return;
    const ok = await deliverAlert(u.rows[0], alert);
    await logAlert(client, u.rows[0], alert, ok);
  } catch (e) {
    console.error('[USER-ALERT ERROR]', e.message);
  }
};

// Крон напоминаний о нерассмотренных заявках
const startAdminAlertCron = () => {
  if (process.env.NODE_ENV !== 'production' || process.env.DISABLE_NOTIFICATIONS === 'true') {
    console.log('🔕 [ADMIN-ALERT] Напоминания о заявках отключены (не production или DISABLE_NOTIFICATIONS=true)');
    return;
  }

  cron.schedule('* * * * *', async () => {
    const client = await connectDB();
    try {
      const admins = await getAdmins(client);
      if (admins.length === 0) return;

      // 1) Заявки на регистрацию: юзер создан, но роли ещё не назначены (не одобрен)
      // Критерий «заявка на регистрацию» — ровно как в GET /api/admin/users/pending:
      // is_active = false. Тогда крон и вкладка «Заявки» всегда согласованы:
      // напоминания прекращаются в тот же момент, когда юзер исчезает со вкладки
      const pendingRegs = await client.query(
        `SELECT u.id, u.name, u.phone, u.email,
                FLOOR(EXTRACT(EPOCH FROM (NOW() - u.created_at)) / 60)::int AS age_min
         FROM users u
         WHERE u.is_active = false
         ORDER BY u.created_at`
      );
      for (const pu of pendingRegs.rows) {
        if (!dueForReminder(pu.age_min)) continue;
        const title = '🔔 Заявка на регистрацию ждёт одобрения';
        const body = `${pu.name || 'Без имени'}${pu.phone ? `, ${pu.phone}` : ''}${pu.email ? `, ${pu.email}` : ''} — ждёт уже ${pu.age_min} мин.`;
        for (const admin of admins) {
          await deliverAlert(admin, { title, body, url: ADMIN_USERS_URL, kind: 'reg_pending_reminder' });
        }
      }

      // 2) Заявки на подписки: status = 'pending'
      const pendingSubs = await client.query(
        `SELECT r.id, r.user_id, r.plan_code,
                u.name AS user_name, u.phone AS user_phone,
                s.title AS seminar_title,
                FLOOR(EXTRACT(EPOCH FROM (NOW() - r.created_at)) / 60)::int AS age_min
         FROM subscriptions_requests r
         LEFT JOIN users u ON u.id = r.user_id
         LEFT JOIN videoseminar_seminars s ON s.id = r.seminar_id
         WHERE r.status = 'pending'
         ORDER BY r.created_at`
      );
      for (const pr of pendingSubs.rows) {
        if (!dueForReminder(pr.age_min)) continue;
        const isDemo = pr.plan_code === 'seminar_demo';
        const title = isDemo ? '🔔 Заявка на демо-доступ ждёт обработки' : '🔔 Заявка на подписку ждёт обработки';
        const body = `${pr.user_name || 'Без имени'}${pr.user_phone ? `, ${pr.user_phone}` : ''} — ${isDemo ? 'демо' : 'подписка'}${pr.seminar_title ? ` «${pr.seminar_title}»` : ''}, ждёт уже ${pr.age_min} мин.`;
        for (const admin of admins) {
          if (pr.user_id && pr.user_id === admin.id) continue; // админ сам себе не напоминает
          await deliverAlert(admin, { title, body, url: ADMIN_USERS_URL, kind: 'sub_pending_reminder' });
        }
      }

      // 3) Экспирация подписок. Дедупликация — по журналу appt_notifications:
      // шлём, только если успешной записи с этим (user_id, kind, text) ещё нет.
      // Дата экспирации в тексте делает событие уникальным: продлили — истекло снова —
      // текст новый — оповещение уйдёт заново
      const expired = await client.query(
        `SELECT su.user_id, su.plan_code, su.expires_at,
                u.name AS user_name, u.phone AS user_phone,
                s.title AS seminar_title
         FROM subscriptions_user su
         LEFT JOIN users u ON u.id = su.user_id
         LEFT JOIN videoseminar_seminars s ON s.id = su.seminar_id
         WHERE su.expires_at IS NOT NULL AND su.expires_at <= NOW()`
      );
      for (const ex of expired.rows) {
        const isDemo = ex.plan_code === 'seminar_demo';
        const title = isDemo ? '⏱ Демо-доступ завершён' : '⏱ Подписка истекла';
        const expDate = new Date(ex.expires_at).toLocaleDateString('ru-RU');

        // Юзеру. Если доставки не было (нет каналов или упало) — статус failed,
        // и на следующем тике попробуем снова: догоним, когда канал появится
        if (ex.user_id) {
          const userBody = ex.seminar_title
            ? `Доступ к «${ex.seminar_title}» до ${expDate} закончился.`
            : `Срок подписки (до ${expDate}) закончился.`;
          if (!(await alreadySent(client, ex.user_id, 'sub_expired', `${title}: ${userBody}`))) {
            await notifyUser(ex.user_id, { title, body: userBody, url: '/larchik/seminars', kind: 'sub_expired', email: true });
          }
        }

        // Админам — в тексте имя и телефон юзера, поэтому события разных юзеров не путаются
        const adminBody = `${ex.user_name || 'Без имени'}${ex.user_phone ? `, ${ex.user_phone}` : ''}: ${isDemo ? 'демо' : 'подписка'}${ex.seminar_title ? ` «${ex.seminar_title}»` : ''} — срок (до ${expDate}) вышел.`;
        for (const admin of admins) {
          if (await alreadySent(client, admin.id, 'sub_expired_admin', `${title}: ${adminBody}`)) continue;
          const ok = await deliverAlert(admin, { title, body: adminBody, kind: 'sub_expired_admin' });
          await logAlert(client, admin, { title, body: adminBody, kind: 'sub_expired_admin' }, ok);
        }
      }
    } catch (e) {
      console.error('[ADMIN-ALERT CRON ERROR]', e.message);
    }
  });
};

module.exports = { startNotificationCron, sendPushToUser, notifyAdmins, notifyUser, startAdminAlertCron, sendEmail };

