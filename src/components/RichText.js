//src/components/RichText.js
// RichText.js — мини-разметка для текстовых полей проекта.
// Разметка: **жирный**, *курсив*, ~~зачёркнутый~~, ==крупный==, ~мелкий~,
//           {{цвет|текст}}, [текст](/путь) — ссылка, ![подпись](адрес) — картинка.
// Картинка с адресом yadi.sk рендерится через MediaRichImage (blob, как в MediaViewer).
// Вложенность не поддерживается. Многострочность — по \n.
//
// Просмотр: {renderRichText(текст)} или {renderRichText(текст, 'Не указан')}
// Редактор: <FormattedTextarea name="..." value={...} onChange={...} rows={4} style={{...}} />

import React, { useRef, useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import API_URL, { config } from '../config/api'
import blobCache from './mediaBlobCache';  // Кэш blob'ов для картинок внутри rich text — принцип тот же, что в MediaViewer

// ===== Реестр страниц проекта для вставки ссылок =====
// kind: 'list' — страница-список (ссылка вставляется сразу),
//       'item' — карточка сущности (второй шаг: поиск и выбор конкретной)
export const PAGE_REGISTRY = [
  { label: 'Мышца',           kind: 'item', pattern: '/muscle/:id',         searchApi: '/api/muscles',            titleField: ['name_ru', 'name'] },
  { label: 'Группа мышц',     kind: 'item', pattern: '/group/:id',          searchApi: '/api/muscle-groups',      titleField: ['name'] },
  { label: 'Дисфункция',      kind: 'item', pattern: '/dysfunction/:id',    searchApi: '/api/dysfunctions',       titleField: ['name'] },
  { label: 'Орган',           kind: 'item', pattern: '/organ/:id',          searchApi: '/api/organs',             titleField: ['name_ru', 'name'] },
  { label: 'Меридиан',        kind: 'item', pattern: '/meridian/:id',       searchApi: '/api/meridians',          titleField: ['name_ru', 'name'] },
  { label: 'Класс рецепторов',kind: 'item', pattern: '/receptor_class/:id', searchApi: '/api/receptor_classes',   titleField: ['name'] },
  { label: 'Рецептор',        kind: 'item', pattern: '/receptor/:id',       searchApi: '/api/receptors',          titleField: ['name'] },
  { label: 'Инструмент',      kind: 'item', pattern: '/tool/:id',           searchApi: '/api/tools',              titleField: ['name'] },
  { label: 'Заход',          kind: 'item', pattern: '/entry/:id',          searchApi: '/api/entries',            titleField: ['title', 'name'] },
  { label: 'Полезность',      kind: 'item', pattern: '/usefulness/:id',     searchApi: '/api/usefulness',         titleField: ['title', 'name'] },
  { label: 'Все мышцы',       kind: 'list', path: '/muscles' },
  { label: 'Все дисфункции',  kind: 'list', path: '/dysfunctions' },
  { label: 'Все группы',      kind: 'list', path: '/groups' },
  { label: 'Все органы',      kind: 'list', path: '/organs' },
  { label: 'Все меридианы',   kind: 'list', path: '/meridians' },
  { label: 'Все рецепторы',   kind: 'list', path: '/receptors' },
  { label: 'Инструменты',     kind: 'list', path: '/tools' },
  { label: 'Заходы',          kind: 'list', path: '/entries' },
  { label: 'Полезности',      kind: 'list', path: '/usefulness' },
  { label: 'Семинары',        kind: 'list', path: '/seminars' },
];



// ===== Рендер картинок из Я.Диска без вьюера =====

export function MediaRichImage({ src, alt, widthPct }) {
  const [blobUrl, setBlobUrl] = useState(() => blobCache.get(src) || null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (blobCache.has(src)) { setBlobUrl(blobCache.get(src)); return; }
      const mode = config.YANDEX_DISK_MODE;
      try {
        let response;
        if (mode === 'embed') {
          const apiResponse = await fetch(`https://cloud-api.yandex.net/v1/disk/public/resources/download?public_key=${encodeURIComponent(src)}`);
          const data = await apiResponse.json();
          if (!data.href) throw new Error('Не удалось получить прямую ссылку');
          response = await fetch(data.href);
        } else if (mode === 'curl') {
          response = await fetch(`${API_URL}/api/curl-proxy-file?url=${encodeURIComponent(src)}&size=M`);
        } else {
          // legacy: file_url в rich text не хранится (протухает), остаётся прямая ссылка
          setBlobUrl(src);
          return;
        }
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        blobCache.set(src, url);
        if (!cancelled) setBlobUrl(url);
      } catch (err) {
        console.error('[MediaRichImage] ошибка загрузки:', err);
        if (!cancelled) setError(true);
      }
    };
    load();
    return () => { cancelled = true; };
  }, [src]);

  if (error)
    return <span style={{ color: '#999', fontStyle: 'italic' }}>🖼️ Изображение не загрузилось</span>;
  if (!blobUrl)
    return <span style={{ color: '#999', fontStyle: 'italic' }}>🖼️ Загрузка изображения…</span>;
    return <img src={blobUrl} alt={alt || 'Изображение'} style={{ maxWidth: '100%', borderRadius: '4px', margin: '4px 0', width: widthPct ? `${widthPct}%` : undefined, 
    display: widthPct ? 'block' : undefined }} />;
}

// ===== Парсер мини-разметки =====

// Порядок в регулярке важен: картинка раньше ссылки, ~~ раньше ~, ** раньше *
const INLINE_RE = /(!\[[^\]]*\]\([^)]+\)|\[[^\]]+\]\([^)]+\)|\{\{[^|{}]+\|[^{}]+\}\}|\*\*[^*]+\*\*|\*[^*]+\*|~~[^~]+~~|==[^=]+==|~[^~]+~)/g;

export const renderInline = (line) => {
  const parts = line.split(INLINE_RE);
  return parts.map((part, i) => {
    let m;
    // ![подпись|50%](адрес) — картинка с размером; подпись и процент необязательны
    if ((m = part.match(/^!\[([^\]]*)\]\(([^)]+)\)$/))) {
      let caption = m[1], widthPct = null;
      const wm = caption.match(/^(.*)\|(\d{1,3})%$/);
      if (wm) { caption = wm[1]; widthPct = Math.min(100, parseInt(wm[2], 10)); }
      const imgStyle = { maxWidth: '100%', borderRadius: '4px', margin: '4px 0', width: widthPct ? `${widthPct}%` : undefined, display: widthPct ? 'block' : undefined };
      return m[2].includes('yadi.sk')
        ? <MediaRichImage key={i} src={m[2]} alt={caption} widthPct={widthPct} />
        : <img key={i} src={m[2]} alt={caption} style={imgStyle} />;
    }
    // [текст](адрес) — внутренняя ссылка (React Router) или внешняя
    if ((m = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/)))
      return m[2].startsWith('/')
        ? <Link key={i} to={m[2]}>{m[1]}</Link>
        : <a key={i} href={m[2]} target="_blank" rel="noopener noreferrer">{m[1]}</a>;
    // {{цвет|текст}} — внутри текст рекурсивно обрабатываем (курсив, жирный и т.д.)
    if ((m = part.match(/^\{\{([^|{}]+)\|([^{}]+)\}\}$/)))
      return <span key={i} style={{ color: m[1].trim() }}>{renderInline(m[2])}</span>;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4)
      return <strong key={i}>{renderInline(part.slice(2, -2))}</strong>;
    if (part.startsWith('~~') && part.endsWith('~~') && part.length > 4)
      return <s key={i}>{renderInline(part.slice(2, -2))}</s>;
    if (part.startsWith('==') && part.endsWith('==') && part.length > 4)
      return <span key={i} style={{ fontSize: '1.25em' }}>{renderInline(part.slice(2, -2))}</span>;
    if (part.startsWith('~') && part.endsWith('~') && part.length > 2)
      return <span key={i} style={{ fontSize: '0.8em' }}>{renderInline(part.slice(1, -1))}</span>;
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2)
      return <em key={i}>{renderInline(part.slice(1, -1))}</em>;
    return part;
  });
};

export const renderRichText = (text, emptyLabel = 'Не указано') => {
  if (!text) return <span style={{ color: '#999', fontStyle: 'italic' }}>{emptyLabel}</span>;
  const lines = text.split('\n');
  return lines.map((line, index) => (
    <React.Fragment key={index}>
      {renderInline(line)}
      {index < lines.length - 1 && <br />}
    </React.Fragment>
  ));
};

// ===== Модалка выбора изображения из медиатеки =====
// Лёгкая версия: только поиск и выбор, БЕЗ привязки к сущности (linkMedia не вызывается)

function MediaPickerModal({ onClose, onSelect }) {
  const [search, setSearch] = useState('');
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(true);

  const loadFiles = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ search, file_type: 'image', limit: 50 });
      const response = await fetch(`${API_URL}/api/media/files?${params}`);
      const result = await response.json();
      if (!result.success) throw new Error(result.error || 'Unknown error');
      setFiles((result.files || []).filter(f => f.public_url));
    } catch (err) {
      console.error('[MediaPicker] ошибка загрузки:', err);
      setFiles([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(loadFiles, search ? 500 : 0);
    return () => clearTimeout(timer);
  }, [search]);

  // Превью в сетке — те же прокси-адреса, что в getThumbnailUrl (embed/curl)
  const thumbSrc = (item) => {
    const mode = config.YANDEX_DISK_MODE;
    if (mode === 'embed')
      return `${API_URL}/api/yandex-preview?url=${encodeURIComponent(item.public_url)}&size=${config.YANDEX_PREVIEW_SIZE}&mode=embed`;
    if (mode === 'curl')
      return `${API_URL}/api/curl-proxy-image?url=${encodeURIComponent(item.public_url)}&size=${config.YANDEX_PREVIEW_SIZE}`;
    return null;
  };

  const fmtSize = (b) => {
    const n = parseInt(b || 0, 10);
    return n >= 1048576 ? (n / 1048576).toFixed(1) + ' МБ' : Math.ceil(n / 1024) + ' КБ';
  };

  return (
    <div onClick={onClose} style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div onClick={(e) => e.stopPropagation()} style={{ backgroundColor: 'white', borderRadius: '8px', width: '700px', maxWidth: '90vw', maxHeight: '80vh', display: 'flex', flexDirection: 'column', padding: '20px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
          <h3 style={{ margin: 0 }}>Выберите изображение (размер спросится после выбора)</h3>
          <button onClick={onClose} style={{ border: 'none', background: 'none', fontSize: '20px', cursor: 'pointer' }}>✕</button>
        </div>
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Поиск по названию…"
          autoFocus
          style={{ padding: '8px', border: '1px solid #ddd', borderRadius: '4px', marginBottom: '12px' }}
        />
        <div style={{ overflowY: 'auto', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '10px', flex: 1 }}>
          {loading && <div>Загрузка…</div>}
          {!loading && files.length === 0 && <div style={{ color: '#999' }}>Ничего не найдено</div>}
          {!loading && files.map(item => {
            const src = thumbSrc(item);
            return (
              <div
                key={item.id}
                onClick={() => onSelect(item)}
                style={{ border: '1px solid #ddd', borderRadius: '6px', padding: '6px', cursor: 'pointer', textAlign: 'center' }}
                onMouseEnter={(e) => { e.currentTarget.style.borderColor = '#007bff'; }}
                onMouseLeave={(e) => { e.currentTarget.style.borderColor = '#ddd'; }}
              >
                {src
                  ? <img src={src} alt={item.file_name} style={{ width: '100%', height: '100px', objectFit: 'cover', borderRadius: '4px' }} />
                  : <div style={{ fontSize: '36px' }}>🖼️</div>}
                <div style={{ fontSize: '11px', marginTop: '4px', wordBreak: 'break-word' }}>{item.file_name}</div>
                <div style={{ fontSize: '10px', color: '#999' }}>{fmtSize(item.file_size)}</div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ===== Модалка выбора страницы проекта для вставки ссылки =====
// Шаг 1: выбор типа страницы из реестра. Шаг 2 (для карточек): поиск и выбор сущности.

function PagePickerModal({ onClose, onSelect, initialText }) {
  const [step, setStep] = useState('type');   // 'type' | 'search'
  const [pageType, setPageType] = useState(null);
  const [search, setSearch] = useState('');
  // Текст ссылки: предзаполнен выделенным фрагментом; пусто — возьмём название выбранной страницы
  const [linkText, setLinkText] = useState(initialText || '');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);

  const getTitle = (item) => {
    for (const f of pageType.titleField) {
      if (item[f]) return item[f];
    }
    return item.name || item.title || '(без названия)';
  };

  const loadItems = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ search, limit: 50 });
      const response = await fetch(`${API_URL}${pageType.searchApi}?${params}`);
      const result = await response.json();
      if (!result.success) throw new Error(result.error || 'Unknown error');
      const list = result.data || result.files || result.items || [];
      // Клиентский фильтр-страховка: если бэкенд проигнорировал search
      const q = search.trim().toLowerCase();
      setItems(q ? list.filter(it => getTitle(it).toLowerCase().includes(q)) : list);
    } catch (err) {
      console.error('[PagePicker] ошибка загрузки:', err);
      setItems([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (step !== 'search') return;
    const timer = setTimeout(loadItems, search ? 500 : 0);
    return () => clearTimeout(timer);
  }, [search, step]); // eslint-disable-line

  // Ссылка в текст: текст ссылки — название, адрес — из паттерна реестра.
  // Квадратные скобки в названии вырезаем, иначе сломают разметку ссылки
  const buildLink = (title, href) => {
    const safeTitle = String(title || '').split('[').join('').split(']').join('');
    return `[${safeTitle}](${href})`;
  };

  if (step === 'type') {
    return (
      <div onClick={onClose} style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div onClick={(e) => e.stopPropagation()} style={{ backgroundColor: 'white', borderRadius: '8px', width: '420px', maxWidth: '90vw', maxHeight: '80vh', display: 'flex', flexDirection: 'column', padding: '20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
            <h3 style={{ margin: 0 }}>На какую страницу ссылка?</h3>
            <button onClick={onClose} style={{ border: 'none', background: 'none', fontSize: '20px', cursor: 'pointer' }}>✕</button>
          </div>
          <div style={{ fontSize: '13px', color: '#666', marginBottom: '4px' }}>
            Текст ссылки: выделенный фрагмент (можно отредактировать). Если поле пустое — подписью станет название выбранной страницы.
          </div>
          <input
            type="text"
            value={linkText}
            onChange={(e) => setLinkText(e.target.value)}
            placeholder="Текст ссылки (пусто — название страницы)"
            style={{ padding: '8px', border: '1px solid #ddd', borderRadius: '4px', marginBottom: '12px', width: '100%', boxSizing: 'border-box' }}
          />
          <div style={{ overflowY: 'auto' }}>
            {PAGE_REGISTRY.map((pt, idx) => (
              <div
                key={idx}
                onClick={() => {
                  if (pt.kind === 'list') {
                    onSelect(buildLink(linkText.trim() || pt.label, pt.path));
                  } else {
                    setPageType(pt);
                    setStep('search');
                  }
                }}
                style={{ padding: '10px 12px', borderRadius: '6px', cursor: 'pointer', borderBottom: '1px solid #eee' }}
                onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#f0f6ff'; }}
                onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
              >
                {pt.kind === 'item' ? `${pt.label} →` : pt.label}
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div onClick={onClose} style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div onClick={(e) => e.stopPropagation()} style={{ backgroundColor: 'white', borderRadius: '8px', width: '560px', maxWidth: '90vw', maxHeight: '80vh', display: 'flex', flexDirection: 'column', padding: '20px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
          <h3 style={{ margin: 0 }}>Выберите: {pageType.label}</h3>
          <button onClick={() => setStep('type')} title="Назад к типам" style={{ border: 'none', background: 'none', fontSize: '20px', cursor: 'pointer' }}>←</button>
        </div>
        <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Поиск по названию…"
            autoFocus
            style={{ padding: '8px', border: '1px solid #ddd', borderRadius: '4px', flex: 1 }}
          />
        </div>
        <input
          type="text"
          value={linkText}
          onChange={(e) => setLinkText(e.target.value)}
          placeholder="Текст ссылки (пусто — название сущности)"
          style={{ padding: '8px', border: '1px solid #ddd', borderRadius: '4px', marginBottom: '12px', width: '100%', boxSizing: 'border-box' }}
        />
        <div style={{ overflowY: 'auto', flex: 1 }}>
          {loading && <div>Загрузка…</div>}
          {!loading && items.length === 0 && <div style={{ color: '#999' }}>Ничего не найдено</div>}
          {!loading && items.map(item => (
            <div
              key={item.id}
              onClick={() => onSelect(buildLink(linkText.trim() || getTitle(item), pageType.pattern.replace(':id', item.id)))}
              style={{ padding: '10px 12px', borderRadius: '6px', cursor: 'pointer', borderBottom: '1px solid #eee' }}
              onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#f0f6ff'; }}
              onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
            >
              {getTitle(item)}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ===== Модалка выбора цвета =====
// Свотчи предопределённых цветов + системный выбор (input color) + ручной ввод hex

const PRESET_COLORS = [
  // Красные и оранжево-жёлтые
  { c: '#c0392b', n: 'тёмно-красный' }, { c: '#e74c3c', n: 'красный' },
  { c: '#922b21', n: 'кирпичный' },     { c: '#d35400', n: 'тыквенный' },
  { c: '#e67e22', n: 'оранжевый' },     { c: '#f39c12', n: 'жёлтый' },
  { c: '#b7950b', n: 'горчичный' },     { c: '#7d6608', n: 'тёмно-горчичный' },
  // Зелёные и бирюзовые
  { c: '#27ae60', n: 'зелёный' },       { c: '#1e8449', n: 'тёмно-зелёный' },
  { c: '#145a32', n: 'хвойный' },       { c: '#16a085', n: 'бирюзовый' },
  { c: '#117864', n: 'тёмно-бирюзовый' },{ c: '#76d7c4', n: 'светло-бирюзовый' },
  // Синие и голубые
  { c: '#2980b9', n: 'синий' },         { c: '#1a5276', n: 'тёмно-синий' },
  { c: '#2471a3', n: 'небесно-синий' }, { c: '#5dade2', n: 'голубой' },
  // Фиолетовые и розовые
  { c: '#8e44ad', n: 'фиолетовый' },    { c: '#5b2c6f', n: 'тёмно-фиолетовый' },
  { c: '#c2185b', n: 'малиновый' },     { c: '#9a7d9d', n: 'лиловый' },
  // Нейтральные
  { c: '#7f8c8d', n: 'серый' },         { c: '#34495e', n: 'тёмно-серый' },
];


function ColorPickerModal({ onClose, onPick }) {
  const [color, setColor] = useState('#c0392b');

  const swatchStyle = (c) => ({
    width: '36px', height: '36px', borderRadius: '6px', cursor: 'pointer',
    backgroundColor: c, border: '1px solid rgba(0,0,0,0.15)',
    boxShadow: 'inset 0 0 2px rgba(0,0,0,0.2)',
  });

  return (
    <div onClick={onClose} style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 1001, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div onClick={(e) => e.stopPropagation()} style={{ backgroundColor: 'white', borderRadius: '8px', width: '380px', maxWidth: '90vw', padding: '20px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
          <h3 style={{ margin: 0 }}>Цвет текста</h3>
          <button onClick={onClose} style={{ border: 'none', background: 'none', fontSize: '20px', cursor: 'pointer' }}>✕</button>
        </div>

        <div style={{ fontSize: '13px', color: '#666', marginBottom: '8px' }}>Предопределённые цвета:</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '16px' }}>
          {PRESET_COLORS.map((p) => (
            <div
              key={p.c}
              title={p.n}
              style={swatchStyle(p.c)}
              onClick={() => onPick(p.c)}
            />
          ))}
        </div>

        <div style={{ fontSize: '13px', color: '#666', marginBottom: '8px' }}>
          Или произвольный цвет: клик по цветному квадратику откроет системную палитру с пипеткой
        </div>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <input
            type="color"
            value={color}
            title="Клик — системная палитра с пипеткой"
            onChange={(e) => setColor(e.target.value)}
            style={{ width: '44px', height: '36px', padding: '0', border: '1px solid #ddd', borderRadius: '4px', cursor: 'pointer', background: 'none' }}
          />
          <input
            type="text"
            value={color}
            onChange={(e) => {
              const v = e.target.value.trim();
              if (/^#[0-9a-fA-F]{0,6}$/.test(v)) setColor(v);
            }}
            placeholder="#c0392b"
            style={{ padding: '8px', border: '1px solid #ddd', borderRadius: '4px', flex: 1 }}
          />
          <button
            type="button"
            onClick={() => /^#[0-9a-fA-F]{6}$/.test(color) ? onPick(color) : null}
            style={{ padding: '8px 14px', border: '1px solid #ddd', background: '#fff', borderRadius: '4px', cursor: 'pointer' }}
          >
            Выбрать
          </button>
        </div>
      </div>
    </div>
  );
}

// ===== Редактор с панелью разметки =====

export function FormattedTextarea({ name, value, onChange, rows, style, placeholder }) {
  const ref = useRef(null);
  const [showPicker, setShowPicker] = useState(false);
  const [showPagePicker, setShowPagePicker] = useState(false);
  const [showColorPicker, setShowColorPicker] = useState(false);
  const pendingInsertRef = useRef(null);

  const wrap = (before, after) => {
    const ta = ref.current;
    if (!ta) return;
    const s = ta.selectionStart, e = ta.selectionEnd;
    const selected = value.slice(s, e) || 'текст';
    const newValue = value.slice(0, s) + before + selected + after + value.slice(e);
    onChange({ target: { name, value: newValue } });
    requestAnimationFrame(() => {
      ta.focus();
      ta.setSelectionRange(s + before.length, s + before.length + selected.length);
    });
  };

  // Ссылка: открываем меню выбора страницы; выделенный текст пойдёт в подпись ссылки
  const openPagePicker = () => {
    const ta = ref.current;
    if (!ta) return;
    const s = ta.selectionStart, e = ta.selectionEnd;
    pendingInsertRef.current = { s, e, selectedText: value.slice(s, e) };
    setShowPagePicker(true);
  };

  const handlePickPage = (linkText) => {
    const { s, e } = pendingInsertRef.current || { s: value.length, e: value.length };
    onChange({ target: { name, value: value.slice(0, s) + linkText + value.slice(e) } });
    setShowPagePicker(false);
  };

  // Картинка: открываем модалку выбора медиа, позиция вставки запоминается заранее
  const openImagePicker = () => {
    const ta = ref.current;
    if (!ta) return;
    pendingInsertRef.current = { s: ta.selectionStart, e: ta.selectionEnd };
    setShowPicker(true);
  };

  const handlePickImage = (item) => {
    const { s, e } = pendingInsertRef.current || { s: value.length, e: value.length };
    const sizeInput = window.prompt('Ширина картинки в % (Enter или пусто — на всю ширину, отмена — то же самое)', '100');
    const pct = sizeInput && sizeInput.trim() !== '' ? parseInt(sizeInput, 10) : null;
    const caption = pct && pct > 0 && pct <= 100 ? `${item.file_name}|${pct}%` : item.file_name;
    const insertText = `![${caption}](${item.public_url})`;
    onChange({ target: { name, value: value.slice(0, s) + insertText + value.slice(e) } });
    setShowPicker(false);
  };

  // Цвет: открываем модалку выбора, позиция вставки запоминается заранее
  const openColorPicker = () => {
    const ta = ref.current;
    if (!ta) return;
    pendingInsertRef.current = { s: ta.selectionStart, e: ta.selectionEnd };
    setShowColorPicker(true);
  };

  const handlePickColor = (color) => {
    const { s, e } = pendingInsertRef.current || { s: value.length, e: value.length };
    const selected = value.slice(s, e) || 'текст';
    const newValue = value.slice(0, s) + `{{${color}|${selected}}}` + value.slice(e);
    onChange({ target: { name, value: newValue } });
    setShowColorPicker(false);
  };

  const btnStyle = { padding: '2px 10px', border: '1px solid #ddd', background: '#fff', borderRadius: '4px', cursor: 'pointer', fontSize: '12px' };

  return (
    <div>
      <div style={{ marginBottom: '4px', display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
        <button type="button" style={btnStyle} title="Жирный" onClick={() => wrap('**', '**')}><b>Ж</b></button>
        <button type="button" style={btnStyle} title="Курсив" onClick={() => wrap('*', '*')}><i>К</i></button>
        <button type="button" style={btnStyle} title="Зачёркнутый" onClick={() => wrap('~~', '~~')}><s>З</s></button>
        <button type="button" style={btnStyle} title="Крупный текст" onClick={() => wrap('==', '==')}>Круп</button>
        <button type="button" style={btnStyle} title="Мелкий текст" onClick={() => wrap('~', '~')}>Мелк</button>
        <button type="button" style={{ ...btnStyle, color: '#c0392b', fontWeight: 'bold' }} 
                title="Цвет текста: выберите из палитры или задайте свой" onClick={openColorPicker}>Цвет
        </button>
        <button type="button" style={btnStyle} title=" Ссылка на страницу проекта. Выделите фрагмент — он станет текстом ссылки; 
            или не выделяйте — тогда возьмём название выбранной страницы" 
            onClick={openPagePicker}>Ссылка
        </button>
        <button type="button" style={btnStyle} title="Картинка из медиатеки" onClick={openImagePicker}>Карт</button>
      </div>
      <textarea ref={ref} name={name} value={value} onChange={onChange} rows={rows} style={style} placeholder={placeholder} />
      {showPicker && (
        <MediaPickerModal
          onClose={() => setShowPicker(false)}
          onSelect={handlePickImage}
        />
      )}
      {showPagePicker && (
        <PagePickerModal
          onClose={() => setShowPagePicker(false)}
          onSelect={handlePickPage}
          initialText={pendingInsertRef.current?.selectedText || ''}
        />
      )}
      {showColorPicker && (
        <ColorPickerModal
          onClose={() => setShowColorPicker(false)}
          onPick={handlePickColor}
        />
      )}
    </div>
  );
}
