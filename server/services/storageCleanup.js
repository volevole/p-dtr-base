// server/services/storageCleanup.js
const fs = require('fs');
const path = require('path');
const { connectDB } = require('../db');
const { STORAGE_DIR } = require('./videoService');

// Правильное имя файла кэша: <uuid>.<видео-расширение>
const VIDEO_FILE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(mp4|webm|mov|avi|mkv)$/i;
// Файлы кэша, которые не просматривались дольше этого срока, — кандидаты на удаление.
// Файл кэша безопасно удалять всегда: при следующем просмотре он перекачается с Я.Диска
const STALE_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;


/**
 * Отчёт по хранилищу: что можно удалить. Ничего не удаляет.
 */
const buildCleanupReport = async () => {
  const client = await connectDB();
  try {
    if (!fs.existsSync(STORAGE_DIR)) return { orphans: [], stale: [], totalSize: 0, staleSize: 0 };

    const candidates = fs.readdirSync(STORAGE_DIR).filter(f => f !== '.gitkeep');
    if (candidates.length === 0) return { orphans: [], stale: [], totalSize: 0, staleSize: 0 };

    // Один запрос в БД: какие из id реально существуют
    const ids = candidates
      .filter(f => VIDEO_FILE_RE.test(f))
      .map(f => f.replace(/\.[^.]+$/, ''));
    const known = new Set();
    if (ids.length > 0) {
      const res = await client.query(
        'SELECT id FROM media_files WHERE id = ANY($1::uuid[])',
        [ids]
      );
      for (const row of res.rows) known.add(row.id);
    }

    const orphans = [];
    const stale = [];

    for (const f of candidates) {
      const stat = fs.statSync(path.join(STORAGE_DIR, f));
      const base = f.replace(/\.[^.]+$/, '');
      if (f.toLowerCase().endsWith('.part')) {
        orphans.push({ file: f, size: stat.size, reason: 'недокачанный остаток (.part)' });
      } else if (VIDEO_FILE_RE.test(f) && !known.has(base)) {
        orphans.push({ file: f, size: stat.size, reason: 'нет записи в media_files' });
      } else if (VIDEO_FILE_RE.test(f) && known.has(base)) {
        // Файл живой, но если его никто не играл STALE_DAYS дней — кэш-кандидат на удаление
        const ageDays = Math.floor((Date.now() - stat.mtimeMs) / DAY_MS);
        if (ageDays >= STALE_DAYS) {
          stale.push({ file: f, size: stat.size, ageDays, reason: `не играли ${ageDays} дн.` });
        }
      } else if (!VIDEO_FILE_RE.test(f)) {
        orphans.push({ file: f, size: stat.size, reason: 'нестандартное имя файла' });
      }
    }
    const totalSize = orphans.reduce((sum, o) => sum + o.size, 0);
    const staleSize = stale.reduce((sum, o) => sum + o.size, 0);
    return { orphans, stale, totalSize, staleSize };
  } finally {
    client.release?.();
  }
};

/**
 * Удаляет файлы из списка. Имена проходят через path.basename —
 * защита от подсовывания путей вроде ../../
 */
const deleteFiles = async (fileNames) => {
  let freed = 0;
  const deleted = [];
  const failed = [];
  for (const name of fileNames) {
    try {
      const safe = path.basename(name);
      const full = path.join(STORAGE_DIR, safe);
      if (fs.existsSync(full)) {
        const size = fs.statSync(full).size;
        fs.unlinkSync(full);
        freed += size;
        deleted.push(safe);
      }
    } catch (err) {
      failed.push({ file: name, error: err.message });
    }
  }
  return { freed, deleted, failed };
};

module.exports = { buildCleanupReport, deleteFiles };
