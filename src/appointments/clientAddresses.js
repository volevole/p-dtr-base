// src/appointments/clientAddresses.js
// Разбор поля address: текст = один адрес, JSON = список адресов.
// Всегда возвращает массив объектов { name, nav, extra } — единый контракт
// для карточки клиента и для обеих кнопок в записи
export const parseClientAddresses = (raw) => {
  if (!raw || !String(raw).trim()) return [{ name: '', nav: '', extra: '' }];
  const s = String(raw).trim();
  if (s.startsWith('[')) {
    try {
      const arr = JSON.parse(s);
      if (Array.isArray(arr)) {
        return arr.map(a => ({
          name: (a && a.name) || '',
          nav: (a && (a.nav || a.address)) || '',
          extra: (a && a.extra) || ''
        }));
      }
    } catch { /* невалидный JSON — падаем вниз, считаем текстом */ }
  }
  return [{ name: '', nav: s, extra: '' }];
};

// Обратно: один адрес без метки и допа — пишем как простой текст (как раньше),
// иначе JSON. Так старые клиенты остаются нетронутыми, пока их не переведут на список
export const serializeClientAddresses = (list) => {
  const clean = (list || []).filter(a => (a.nav || '').trim() || (a.extra || '').trim() || (a.name || '').trim());
  if (clean.length === 0) return '';
  if (clean.length === 1 && !clean[0].name && !clean[0].extra) return clean[0].nav;
  return JSON.stringify(clean);
};
