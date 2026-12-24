// VideoFragmentsPanel.js — таймкоды фрагментов видео в карточке семинара
import React, { useState, useEffect, useCallback, useRef } from 'react';
import API_URL from './config/api';
import { FragmentPlayer } from './SeminarsViewPage';


// fmt — секунды → строка «мм:сс» для показа в полях ввода
const fmt = (s) => (s == null ? '' :
  `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`);

// parse — строка «мм:сс» или «чч:мм:сс» → секунды (или null, если поле пустое/некорректное)
const parse = (str) => {
  if (!str) return null;
  const p = str.split(':').map(Number);
  if (p.some(isNaN)) return null;
  return p.length === 2 ? p[0] * 60 + p[1] : p[0] * 3600 + p[1] * 60 + (p[2] || 0);
};

// fmtDur — длительность фрагмента в секундах → «мм:сс» или «ч:мм:сс» (>59 мин)
const fmtDur = (s) => {
  if (s == null) return '';
  s = Math.round(s);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
    : `${m}:${String(sec).padStart(2, '0')}`;
};


// TimeCodeInput — поле таймкода «мм:сс» с автоформатированием и стрелками ±1 сек.
// Голые цифры на выходе из поля превращаются в «мм:сс»: «1230» → «12:30», «5» → «00:05».
// Стрелки ▲/▼ (и клавиши ↑/↓ в поле) меняют значение на 1 секунду; ниже нуля не уходит.
function TimeCodeInput({ value, onChange, placeholder = 'мм:сс' }) {
  // normalize — приводит ввод к каноническому виду: с двоеточиями дополняем нулями,
  // без двоеточий трактуем как ммсс (3–4 цифры) или просто секунды (1–2 цифры)
  const normalize = (str) => {
    if (!str) return '';
    const cleaned = str.replace(/[^\d:]/g, '');
    if (cleaned.includes(':')) {
      return cleaned.split(':').map(p => p.padStart(2, '0')).join(':');
    }
    if (cleaned.length <= 2) return `00:${cleaned.padStart(2, '0')}`;
    if (cleaned.length <= 4) return `${cleaned.slice(0, -2).padStart(2, '0')}:${cleaned.slice(-2)}`;
    // 5+ цифр — понимаем как ччммсс: «10130» → «01:01:30»
    return `${cleaned.slice(0, -4).padStart(2, '0')}:${cleaned.slice(-4, -2).padStart(2, '0')}:${cleaned.slice(-2)}`;
  };

  const step = (delta) => {
    const secs = parse(value);
    onChange(fmt(Math.max(0, (secs == null ? 0 : secs) + delta)));
  };

  const arrowBtnStyle = { padding: '0 4px', fontSize: '9px', lineHeight: '12px', background: '#e9ecef', color: '#495057', border: '1px solid #ced4da', borderRadius: '3px', cursor: 'pointer' };

  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '2px' }}>
      <input
        value={value}
        onChange={e => onChange(e.target.value)}
        onBlur={() => onChange(normalize(value))}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp') { e.preventDefault(); step(1); }
          if (e.key === 'ArrowDown') { e.preventDefault(); step(-1); }
        }}
        placeholder={placeholder}
        style={{ width: '70px' }}
      />
      <span style={{ display: 'inline-flex', flexDirection: 'column', gap: '1px' }}>
        <button type="button" onClick={() => step(1)} title="+1 секунда" style={arrowBtnStyle}>▲</button>
        <button type="button" onClick={() => step(-1)} title="−1 секунда" style={arrowBtnStyle}>▼</button>
      </span>
    </span>
  );
}

// Палитра цветов сегментов: цвета закреплены за номером фрагмента,
// чтобы №1 на баре и в легенде совпадали
const FRAGMENT_COLORS = [
  '#4caf50', '#2196f3', '#ff9800', '#9c27b0', '#f44336',
  '#00bcd4', '#8bc34a', '#ffc107', '#e91e63', '#3f51b5'
];
const fragColor = (idx) => FRAGMENT_COLORS[idx % FRAGMENT_COLORS.length];


// FragmentTimeline — визуализация ВСЕХ фрагментов видео по всем карточкам:
// бар покрытия + легенда (две колонки, выравнивание по сетке).
// currentIds — Set id фрагментов текущей карточки: на баре белая окантовка,
// в легенде цветная рамка скрина и цветная подложка строки. onWatch(f) — открыть просмотр
// FragmentTimeline — ... onQuickFill(f) — даблклик по «Эта карточка»:
// автозаполнение пустых таймкодов фрагмента текущей карточки
function FragmentTimeline({ frags, currentIds, duration, thumbUrl, onWatch, onQuickFill }) {
  const isCur = (f) => currentIds instanceof Set && currentIds.has(f.id);
  // масштаб: длительность видео, а пока она неизвестна — конец последнего фрагмента
  const scale = duration || (frags.length ? Math.max(...frags.map(f => f.end_time || 0)) : 0) || 1;

  return (
    <div style={{ marginTop: '8px' }}>
      {/* БАР: сегменты всех карточек; фрагменты текущей карточки — с белой окантовкой */}
      <div style={{ position: 'relative', width: '100%', height: '30px', backgroundColor: '#e9ecef', borderRadius: '6px', overflow: 'hidden' }}>
        {frags.map((f, idx) => {
          const start = f.start_time ?? 0;
          const end = f.end_time ?? start;
          const left = (start / scale) * 100;
          const width = Math.max(((end - start) / scale) * 100, 1.5);
          const t = thumbUrl(f.id, f.thumbnail_time);
          return (
            <div
              key={f.id}
              onClick={() => { if (f.start_time != null || f.end_time != null) onWatch(f); }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                if (isCur(f) && onQuickFill) onQuickFill(f);
              }}
              title={`№${idx + 1}: ${fmt(start)} – ${fmt(end)} (${isCur(f) ? 'эта карточка' : f.card_title || '?'})`}
              style={{
                position: 'absolute',
                left: `${left}%`,
                width: `${width}%`,
                top: 0, bottom: 0,
                backgroundColor: fragColor(idx),
                overflow: 'hidden',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'flex-start',
                boxSizing: 'border-box',
                borderRight: '1px solid rgba(255,255,255,0.7)',
                boxShadow: isCur(f) ? 'inset 0 0 0 2px #fff' : 'none'
              }}
            >
              {t && (
                <img
                  src={t}
                  alt=""
                  style={{ height: '100%', maxWidth: 'none', display: 'block' }}
                  onClick={(e) => { e.stopPropagation(); onWatch(f); }}
                />
              )}
              <span style={{
                position: 'absolute', left: '4px', top: '2px',
                fontSize: '10px', fontWeight: 'bold', color: '#fff',
                textShadow: '0 0 3px rgba(0,0,0,0.8)', whiteSpace: 'nowrap'
              }}>№{idx + 1}</span>
            </div>
          );
        })}
      </div>

      {/* ЛЕГЕНДА: сетка 2 колонки — каждый элемент начинается от левого края
          своей колонки, вторые фрагменты в строке выровнены */}
      <div className="frag-legend">
        {frags.map((f, idx) => {
          const cur = isCur(f);
          const color = fragColor(idx);
          const t = thumbUrl(f.id, f.thumbnail_time);
          const dur = (f.start_time != null && f.end_time != null) ? f.end_time - f.start_time : null;
          return (
            <div
              key={f.id}
              onClick={() => { if (f.start_time != null || f.end_time != null) onWatch(f); }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                if (cur && onQuickFill) onQuickFill(f);
              }}
              title={cur
                ? 'Клик — просмотреть фрагмент. Двойной клик — заполнить от конца предыдущего фрагмента'
                : 'Клик — просмотреть фрагмент'}
              style={{
                display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer',
                padding: '3px 6px', borderRadius: '6px',
                backgroundColor: cur ? `${color}26` : 'transparent' // лёгкая подложка цвета фрагмента
              }}
            >
              <span style={{ width: '12px', height: '12px', borderRadius: '3px', backgroundColor: color, flexShrink: 0 }} />
              <span style={{ fontWeight: 'bold', color: '#007bff' }}>№{idx + 1}</span>
              <span style={{ whiteSpace: 'nowrap' }}>{fmt(f.start_time ?? 0)} – {fmt(f.end_time ?? 0)}</span>
              <span style={{ whiteSpace: 'nowrap', color: '#6c757d' }}>{fmtDur(dur)}</span>
              {t && (
                <img
                  src={t}
                  alt=""
                  style={{
                    height: '36px', borderRadius: '3px', flexShrink: 0,
                    border: cur ? `2px solid ${color}` : '1px solid #ddd' // рамка скрина цветом фрагмента
                  }}
                />
              )}
              <span style={{
                whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                fontWeight: cur ? 'bold' : 'normal',
                fontStyle: cur ? 'normal' : 'italic',
                color: cur ? '#28a745' : '#495057'
              }}>
                {cur ? 'Эта карточка' : (f.card_title || 'Без карточки')}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}



// VideoFragmentsPanel — панель управления фрагментами всех видео, привязанных к карточке.
// У каждого видео свой блок, внутри блока — сколько угодно фрагментов (строк таймкодов).
// fragments — массив всех фрагментов карточки; drafts — черновики полей по id фрагмента.
// refreshKey — счётчик изменений медиа из CardEditPage: инкремент вызывает повторную загрузку
// cardDescription / onDescriptionChange — необязательные: текущее описание карточки
// и запись правок в черновик формы карточки (сохранение — кнопкой карточки)
// cardTitle — название текущей карточки: показывается в шапке панели описания,
// когда открыт фрагмент этой карточки (у чужих берём card_title фрагмента)
// cardContext = { seminarId, seminarTitle, sectionId, sectionTitle } — где лежит текущая карточка;
// openCard(cardId) — переход к редактированию другой карточки (навигация — на вызывающей странице)
// onTitleChange — необязательный: запись нового названия карточки страницы в форму
// (чтобы заголовок на странице обновился без перезагрузки; сохранение в БД делает панель)
export default function VideoFragmentsPanel({ cardId, refreshKey = 0, cardDescription, onDescriptionChange, cardTitle, cardContext, openCard, onTitleChange }) {
  const [videos, setVideos] = useState([]);
  const [fragments, setFragments] = useState([]); // все фрагменты карточки
  const [drafts, setDrafts] = useState({}); // { [fragmentId]: {start, end, thumb} }
  const [savingId, setSavingId] = useState(null); // какой фрагмент сейчас сохраняется
  const [viewingMedia, setViewingMedia] = useState(null); // { media, fragment, fragmentId } — открыт в FragmentPlayer
  const [showCaptureBar, setShowCaptureBar] = useState(false); // панель захвата таймкодов из плеера
  const [liveTime, setLiveTime] = useState(null); // текущее время воспроизведения для панели захвата
  const [panelSize, setPanelSize] = useState({ w: 360, h: 520 }); // размер панели захвата — меняется драгом за грип
  const [videoDuration, setVideoDuration] = useState(null); // длительность видео из плеера (сек), для шапки
  const [activeCardId, setActiveCardId] = useState(null); // карточка, с которой панель работает сейчас (число)
  const [treeSel, setTreeSel] = useState({ semId: null, secId: null }); // текущий путь в дереве: семинар/раздел
  const [seekReq, setSeekReq] = useState(null); // { time, n } — команда перемотки плеера
  const seekNRef = useRef(0); // счётчик seek-команд: повторный seek на то же время тоже срабатывает
  const [descDraft, setDescDraft] = useState(''); // черновик описания карточки в панели захвата
  const [descDirty, setDescDirty] = useState(false); // описание менялось — есть несохранённое
  const descDirtyRef = useRef(false); // тот же флаг для обработчиков закрытия (без гонки стейта)
  const descSyncedForRef = useRef(null); // id карточки, чьё описание сейчас в черновике
  const descDraftRef = useRef(''); // актуальный текст черновика — для сохранения вне рендера
  const [durations, setDurations] = useState({}); // { [videoId]: длительность в сек } — из метаданных
  const [allFragments, setAllFragments] = useState({}); // { [videoId]: все фрагменты видео по всем карточкам }


  // Длительности видео для масштаба бара: создаём скрытые <video> с preload="metadata" —
  // качается только заголовок файла, не всё видео
  useEffect(() => {
    let alive = true;
    videos.forEach(v => {
      if (durations[v.id]) return;
      const src = v.file_url || v.url || v.file_path;
      if (!src) return;
      const el = document.createElement('video');
      el.preload = 'metadata';
      el.src = src;
      el.onloadedmetadata = () => { if (alive) setDurations(p => ({ ...p, [v.id]: el.duration })); };
    });
    return () => { alive = false; };
  }, [videos]);


  // Esc закрывает просмотрщик фрагмента
  useEffect(() => {
    if (!viewingMedia) return;
    const onKey = (e) => { if (e.key === 'Escape') closePlayer(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewingMedia]);

  // Панель захвата: время приходит из FragmentPlayer через onTimeUpdate —
  // родные события timeupdate вместо опроса DOM. В ref пишем всегда (captureTo
  // берёт последнее значение даже между рендерами), в state — только когда
  // панель видна, чтобы без панели не гонять ререндеры
  const liveTimeRef = useRef(null);
  const handlePlayerTime = useCallback((t) => {
    liveTimeRef.current = t;
    if (viewingMedia && showCaptureBar) setLiveTime(t);
  }, [viewingMedia, showCaptureBar]);

  // saveCardDescription — сохраняет описание указанной карточки напрямую в БД.
  // Тело PUT собираем ПОЛНЫМ объектом карточки, как в handleSubmit: сначала GET,
  // мержим новое описание — частичное тело могло бы затереть остальные поля.
  // Если ваш GET-роут карточки другой (сверьте с fetchCard) — поправить здесь
  const saveCardDescription = useCallback(async (targetCardId, text) => {
    if (targetCardId == null) return false;
    try {
      const gr = await fetch(`${API_URL}/api/video/cards/${targetCardId}`, { credentials: 'include' });
      const gj = await gr.json();
      if (!gj.success || !gj.data) throw new Error('не удалось прочитать карточку');
      const pr = await fetch(`${API_URL}/api/video/cards/${targetCardId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ ...gj.data, description: text })
      });
      const pj = await pr.json();
      if (!pj.success) throw new Error(pj.error || 'ошибка сервера');
      descDirtyRef.current = false;
      setDescDirty(false);
      return true;
    } catch (err) {
      alert('Ошибка сохранения описания: ' + err.message);
      return false;
    }
  }, []);

  const [reloadTick, setReloadTick] = useState(0); // принудительная перезагрузка после привязки медиа
  const [videoPick, setVideoPick] = useState(null); // шторка выбора видео: { card, videos }

  // чьё описание сейчас в редакторе панели: при открытой шторке выбора видео —
  // карточка, по которой кликнули (решение о видео ещё не принято, но описание уже её);
  // иначе если открыт фрагмент — карточка-владелец фрагмента;
  // если плеер закрыт — активная карточка (страница или выбранная в дереве)
  const descTarget = videoPick

    ? String(videoPick.card.id)
    : (viewingMedia?.fragmentId != null
        ? (viewingMedia.fragCardId ?? activeCardId)
        : activeCardId);


  // синхронизация черновика с карточкой просматриваемого фрагмента: своя — из формы,
  // чужая — с бэкенда. При смене карточки несохранённое описание предыдущей
  // автосохраняется, черновик всегда принадлежит ровно одной карточке
  useEffect(() => {
    const target = descTarget;
    if (target == null) return;
    if (descSyncedForRef.current === target) return;
    const prev = descSyncedForRef.current;
    if (prev != null && descDirtyRef.current) {
      saveCardDescription(prev, descDraftRef.current); // автосохранение при переходе
    }
    descSyncedForRef.current = target;
    descDirtyRef.current = false;
    setDescDirty(false);
    if (target === String(cardId)) {
      descDraftRef.current = cardDescription ?? '';
      setDescDraft(cardDescription ?? '');
    } else {
      descDraftRef.current = '';
      setDescDraft('');
      fetch(`${API_URL}/api/video/cards/${target}`, { credentials: 'include' })
        .then(r => r.json())
        .then(j => {
          const text = j.success ? (j.data.description || '') : '';
          descDraftRef.current = text;
          setDescDraft(text);
        })
        .catch(() => {});
    }
  }, [descTarget, cardDescription, cardId, saveCardDescription]);

  // правки описания: своей карточке — зеркалим в форму (чтобы «Сохранить изменения»
  // карточки не затёрло панельные правки); чужой — только в черновик панели
  const pushDescription = (text) => {
    setDescDraft(text);
    descDraftRef.current = text;
    if (!descDirtyRef.current) { descDirtyRef.current = true; setDescDirty(true); }
    if (descTarget === String(cardId) && onDescriptionChange) {
      onDescriptionChange(text);
    }
  };

  // saveDescIfDirty — автосохранение несохранённого описания активной карточки
  // (вызывается при закрытии плеера и при переключении карточки в дереве)
  const saveDescIfDirty = async () => {
    if (descDirtyRef.current && descSyncedForRef.current != null) {
      await saveCardDescription(descSyncedForRef.current, descDraftRef.current);
    }
  };

    // renameCard — переименовывает карточку: PUT полным объектом (как в saveCardDescription),
  // затем синхронизируем название в кэше дерева, шапке фрагмента и форме страницы
  const renameCard = useCallback(async (targetCardId, newTitle) => {
    const title = (newTitle || '').trim();
    if (targetCardId == null || !title) return false;
    try {
      const gr = await fetch(`${API_URL}/api/video/cards/${targetCardId}`, { credentials: 'include' });
      const gj = await gr.json();
      if (!gj.success || !gj.data) throw new Error('не удалось прочитать карточку');
      const pr = await fetch(`${API_URL}/api/video/cards/${targetCardId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ ...gj.data, title })
      });
      const pj = await pr.json();
      if (!pj.success) throw new Error(pj.error || 'ошибка сервера');
      // кэш дерева: обновляем карточку в списках всех разделов
      setTreeData(t => ({
        ...t,
        cards: Object.fromEntries(Object.entries(t.cards).map(([secId, cards]) =>
          [secId, (cards || []).map(c => (c.id === targetCardId ? { ...c, title } : c))]))
      }));
      // кэш фрагментов: card_title приходит джойном с бэкенда — после переименования
      // обновляем его во всех списках (строки списка пульта и легенда таймлайна)
      setAllFragments(t => Object.fromEntries(Object.entries(t).map(([vid, list]) =>
        [vid, (list || []).map(f => (f.card_id === targetCardId ? { ...f, card_title: title } : f))])));
      // шапка плеера, если открыт фрагмент этой карточки
      if (viewingMedia?.fragCardId === targetCardId) setViewingMedia(m => ({ ...m, fragCardTitle: title }));
      // форма страницы — только для карточки страницы
      if (targetCardId === String(cardId) && onTitleChange) onTitleChange(title);
      return true;
    } catch (err) {
      alert('Ошибка переименования: ' + err.message);
      return false;
    }
  }, [viewingMedia?.fragCardId, cardId, onTitleChange]);

  // ensureMediaLinked — привязка видео к карточке-владельцу фрагмента. Вызывается
  // только при сохранении фрагмента; «already linked» от бэкенда — не ошибка
  const ensureMediaLinked = useCallback(async (mediaFileId, cardId) => {
    if (mediaFileId == null || cardId == null) return true;
    try {
      const lr = await fetch(`${API_URL}/api/media/link`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
        body: JSON.stringify({ mediaFileId, entityType: 'videocard', entityId: cardId, relationType: 'primary' })
      });
      const lj = await lr.json();
      if (lj.success || /already linked/i.test(lj.error || '')) return true;
      throw new Error(lj.error || 'ошибка привязки медиа');
    } catch (err) {
      alert('Ошибка привязки медиа: ' + err.message);
      return false;
    }
  }, []);

  // closePlayer — единая точка закрытия плеера: при выходе автосохраняем описание
  const closePlayer = async () => {
    setViewingMedia(null);
    await saveDescIfDirty();
    // панель могла быть переключена в дереве на другую карточку (activeCardId),
    // а страница под пультом показывает исходную. Возвращаем активную карточку
    // на карточку страницы и перечитываем её медиа/фрагменты с явным id — иначе
    // список фрагментов страницы оставался от последней карточки дерева (у только
    // что созданной фрагментов нет вовсе — секция «Фрагменты видео» пустовала)
    if (cardId != null) {
      setActiveCardId(String(cardId));
      await load(String(cardId));
    }
  };

  // --- Дерево семинаров в шапке панели ---
  const [treeData, setTreeData] = useState({ seminars: null, sections: {}, cards: {} });
  const [treeShown, setTreeShown] = useState(false); // дерево скрыто, показывается хлебная крошка
  const [expandedTree, setExpandedTree] = useState({}); // какие узлы раскрыты: 'sem:<id>' / 'sec:<id>'
  const [newCardFor, setNewCardFor] = useState(null); // sectionId, к которому добавляем карточку
  const [newCardTitle, setNewCardTitle] = useState('');
  // перезагрузка по требованию: load берёт свежий activeCardId на момент вызова
  useEffect(() => { if (reloadTick > 0) load(); }, [reloadTick]);
  // любая новая открытая медиа-цель закрывает шторку выбора видео: решение уже принято.
  // Шторку выставляет только switchCard, и в его ветке viewingMedia не меняется —
  // заслон не мешает ей появиться, но гасит её при любом последующем открытии
  useEffect(() => { if (viewingMedia) setVideoPick(null); }, [viewingMedia]);
  const [renameOpen, setRenameOpen] = useState(false); // инлайн-переименование карточки
  const [renameDraft, setRenameDraft] = useState(''); // черновик нового названия


  // isNeighbor — узел является соседним (сверху или снизу) к текущему в списке
  const isNeighbor = (list, currentId, id) => {
    if (currentId == null || !list) return false;
    const idx = list.findIndex(x => x.id === currentId);
    if (idx === -1) return false;
    return (list[idx - 1] && list[idx - 1].id === id) || (list[idx + 1] && list[idx + 1].id === id);
  };

  // загрузка уровней дерева — те же роуты, что в AdminSeminarsPage
  const fetchSectionsFor = useCallback(async (semId) => {
    try {
      const r = await fetch(`${API_URL}/api/video/seminars/${semId}/sections`, { credentials: 'include' });
      const j = await r.json();
      if (j.success) setTreeData(t => ({ ...t, sections: { ...t.sections, [semId]: j.data } }));
    } catch (e) { console.error('[FragmentsPanel] sections load error:', e); }
  }, []);

  const fetchCardsFor = useCallback(async (secId) => {
    try {
      const r = await fetch(`${API_URL}/api/video/sections/${secId}/cards`, { credentials: 'include' });
      const j = await r.json();
      if (j.success) setTreeData(t => ({ ...t, cards: { ...t.cards, [secId]: j.data } }));
    } catch (e) { console.error('[FragmentsPanel] cards load error:', e); }
  }, []);

  // активная карточка: старт — карточка страницы; при смене страницы — сброс
  useEffect(() => {
    setActiveCardId(cardId == null ? null : String(cardId)); // id карточек — UUID-строки
  }, [cardId]);

  // текущий путь в дереве: старт — контекст карточки страницы, дальше им управляют клики
  useEffect(() => {
    if (cardContext?.seminarId != null) setTreeSel({ semId: cardContext.seminarId, secId: cardContext?.sectionId ?? null });
    else setTreeSel({ semId: null, secId: null }); // страница без контекста — путь в дереве сбрасываем
  }, [cardContext?.seminarId, cardContext?.sectionId]);

  // при наличии контекста грузим список семинаров, разделы текущего семинара
  // и карточки текущего раздела
  useEffect(() => {
    if (!cardContext?.seminarId) return;
    fetch(`${API_URL}/api/video/seminars`, { credentials: 'include' })
      .then(r => r.json())
      .then(j => { if (j.success) setTreeData(t => ({ ...t, seminars: j.data })); })
      .catch(() => {});
    fetchSectionsFor(cardContext.seminarId);
    if (cardContext.sectionId) fetchCardsFor(cardContext.sectionId);
  }, [cardContext?.seminarId, cardContext?.sectionId, fetchSectionsFor, fetchCardsFor]);

  // createCardInTree — создание карточки прямо из панели: тот же роут и тело,
  // что в handleCreateCard; после создания открываем новую карточку в редакторе
  // createCardInTree — создание карточки прямо из пульта (нарезка, не выходя из окна).
  // После создания панель переключается на новую карточку: описание пустое, фрагментов нет.
  // Плеер встаёт в конец самого позднего фрагмента раздела, и в новой карточке сразу
  // создаётся фрагмент с черновиком: Начало = конец позднего + 1 сек,
  // Скрин = Начало + 5 сек, Конец = Начало + 6 сек — админ уточняет от предложенного
  const createCardInTree = async (sectionId, semId) => {
    if (!newCardTitle.trim()) return;
    try {
      const r = await fetch(`${API_URL}/api/video/sections/${sectionId}/cards`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ title: newCardTitle, description: '' })
      });
      const j = await r.json();
      if (!j.success) throw new Error(j.error || 'ошибка сервера');
      const newCardId = j.data.id;
      const newCardTitleSaved = j.data.title;
      setNewCardTitle('');
      setNewCardFor(null);
      await fetchCardsFor(sectionId); // дерево: новая карточка появляется в списке раздела
      setTreeSel({ semId: semId ?? cardContext?.seminarId ?? treeSel.semId, secId: sectionId });
      setActiveCardId(newCardId);

      // самый поздний фрагмент раздела: обходим карточки раздела по свежему списку
      // (кэш дерева мог не успеть обновиться, поэтому грузим напрямую)
      const cr = await fetch(`${API_URL}/api/video/sections/${sectionId}/cards`, { credentials: 'include' });
      const cj = await cr.json();
      const cards = cj.success ? cj.data : [];
      let latest = null; // { fragment, cardId }
      await Promise.all(cards.map(async (c) => {
        if (c.id === newCardId) return; // у новой фрагментов нет по определению
        try {
          const fr = await fetch(`${API_URL}/api/video/cards/${c.id}/fragments`, { credentials: 'include' });
          const fj = await fr.json();
          (fj.success ? fj.data : []).forEach(f => {
            if (f.end_time == null) return;
            if (!latest || f.end_time > latest.fragment.end_time) latest = { fragment: f, cardId: c.id };
          });
        } catch (e) { /* карточка без фрагментов — пропускаем */ }
      }));
      // в разделе нет ни одного фрагмента с концом — позиционировать не на что:
      // плеер закрываем, описание переключается на новую карточку
      if (!latest) { setViewingMedia(null); return; }

      const f = latest.fragment;
      // видео нового фрагмента — то же, где живёт самый поздний фрагмент
      let v = viewingMedia?.media?.id === f.media_file_id ? viewingMedia.media : null;
      if (!v) {
        const mr = await fetch(`${API_URL}/api/media/videocard/${latest.cardId}`, { credentials: 'include' });
        const mj = await mr.json();
        v = (mj.success ? mj.data : []).find(m => m.id === f.media_file_id) || null;
      }
      if (!v) { setViewingMedia(null); return; }

      // пустой фрагмент новой карточки в этом видео
      const fr2 = await fetch(`${API_URL}/api/video/cards/${newCardId}/fragments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ mediaFileId: v.id, start_time: null, end_time: null, thumbnail_time: null })
      });
      const j2 = await fr2.json();
      if (!j2.success) throw new Error(j2.error || 'ошибка сервера');
      const created = j2.data; // роут возвращает строку целиком — id есть
      const start = f.end_time + 1;
      // черновик сеем ДО openFragment: тот заполняет только пустой черновик
      setDrafts(p => ({ ...p, [created.id]: { start: fmt(start), end: fmt(start + 6), thumb: fmt(start + 5) } }));
      // плеер: окно воспроизведения от Начала нового фрагмента — встанет на конец позднего + 1 сек
      setVideoDuration(null);
      setViewingMedia({
        media: v,
        fragment: { start_time: start, end_time: null },
        fragmentId: created.id,
        fragCardId: newCardId,
        fragCardTitle: newCardTitleSaved
      });
      setShowCaptureBar(true);
      setReloadTick(t => t + 1); // панель перечитает медиа и фрагменты новой карточки
    } catch (err) {
      alert('Ошибка создания карточки: ' + err.message);
    }
  };

  // focusTreeOnCard — позиционирует дерево на карточке: путь в treeSel + раскрытие
  // семинара и раздела. Раздел ищем в уже загруженных данных; если его там нет
  // (карточка чужого семинара) — обходим семинары и догружаем уровни с кэшем:
  // повторных запросов по уже загруженным спискам не будет
  const focusTreeOnCard = useCallback(async (targetCardId) => {
    if (targetCardId == null || !treeData.seminars) return;
    // карта «раздел → семинар» из загруженных разделов
    const secToSem = {};
    Object.entries(treeData.sections).forEach(([semId, list]) =>
      (list || []).forEach(sec => { secToSem[sec.id] = semId; }));
    const findInCache = () => {
      for (const [secId, cards] of Object.entries(treeData.cards)) {
        if ((cards || []).some(c => c.id === targetCardId)) return { semId: secToSem[secId] ?? null, secId };
      }
      return null;
    };
    let owner = findInCache();
    if (!owner) {
      // целевой раздел не в кэше — обходим семинары, догружая разделы и их карточки
      for (const sem of treeData.seminars) {
        let secs = treeData.sections[sem.id];
        if (!secs) {
          try {
            const r = await fetch(`${API_URL}/api/video/seminars/${sem.id}/sections`, { credentials: 'include' });
            const j = await r.json();
            secs = j.success ? j.data : [];
            setTreeData(t => ({ ...t, sections: { ...t.sections, [sem.id]: secs } }));
          } catch { secs = []; }
        }
        (secs || []).forEach(sec => { secToSem[sec.id] = sem.id; });
        for (const sec of secs || []) {
          let cards = treeData.cards[sec.id];
          if (!cards) {
            try {
              const r = await fetch(`${API_URL}/api/video/sections/${sec.id}/cards`, { credentials: 'include' });
              const j = await r.json();
              cards = j.success ? j.data : [];
              setTreeData(t => ({ ...t, cards: { ...t.cards, [sec.id]: cards } }));
            } catch { cards = []; }
          }
          if ((cards || []).some(c => c.id === targetCardId)) { owner = { semId: sem.id, secId: sec.id }; break; }
        }
        if (owner) break;
      }
    }
    if (!owner || owner.semId == null) return;
    // раскрываем путь (если ещё не раскрыт) и ставим его текущим (если он не текущий)
    setExpandedTree(p => (p['sem:' + owner.semId] && p['sec:' + owner.secId])
      ? p
      : { ...p, ['sem:' + owner.semId]: true, ['sec:' + owner.secId]: true });
    setTreeSel(p => (p.semId === owner.semId && p.secId === owner.secId)
      ? p
      : { semId: owner.semId, secId: owner.secId });
  }, [treeData]);

  // дерево следует за целью описания: открыли фрагмент чужой карточки — путь в дереве
  // перестраивается на неё; закрыли плеер — вернулся путь активной карточки
  useEffect(() => { focusTreeOnCard(descTarget); }, [descTarget, focusTreeOnCard]);

  // load — тянет привязанные видео и все фрагменты карточки; черновики полей —
  // из существующих значений (только для фрагментов, у которых черновик ещё не заводили)
    // активная карточка; пока она ещё не установлена (первые тики после монтирования) —
    // откат к карточке страницы, чтобы панель не оставалась пустой из-за гонки эффектов
  const loadSeqRef = useRef(0); // счётчик вызовов load: ответ устаревшего вызова не затирает свежие данные
  const load = useCallback(async (overrideId) => {
    const seq = ++loadSeqRef.current;
    const cid = overrideId ?? activeCardId ?? (cardId != null ? String(cardId) : null);
    if (cid == null) return;
    try {
      const [mediaRes, fragRes] = await Promise.all([
        fetch(`${API_URL}/api/media/videocard/${cid}`, { credentials: 'include' }).then(r => r.json()),
        fetch(`${API_URL}/api/video/cards/${cid}/fragments`, { credentials: 'include' }).then(r => r.json())
      ]);
      if (seq !== loadSeqRef.current) return; // пока ждали, load вызвали снова — этот ответ устарел
      //console.log('[Panel] mediaRes:', mediaRes.success, '| videos:', (mediaRes.data || []).length);
      const vids = (mediaRes.success ? mediaRes.data : []).filter(m => m.file_type === 'video');
      setVideos(vids);
      const frags = fragRes.success ? fragRes.data : [];
      setFragments(frags);
      // Все фрагменты каждого видео по всем карточкам — для бара покрытия:
      // фрагменты текущей карточки помечаем is_current (card_id совпадает)
      const allByVideo = {};
      await Promise.all(vids.map(async (v) => {
        try {
          const r = await fetch(`${API_URL}/api/video/media/${v.id}/fragments`, { credentials: 'include' });
          const j = await r.json();
          allByVideo[v.id] = (j.success ? j.data : []);
        } catch (e) {
          console.error('[FragmentsPanel] all fragments load error:', e);
          allByVideo[v.id] = [];
        }
      }));
      if (seq !== loadSeqRef.current) return; // повторная проверка после второго этапа загрузки
      setAllFragments(allByVideo);
      setDrafts(prev => {
        const next = { ...prev };
        frags.forEach(f => {
          if (!next[f.id]) next[f.id] = { start: fmt(f.start_time), end: fmt(f.end_time), thumb: fmt(f.thumbnail_time) };
        });
        return next;
      });
    } catch (e) {
      console.error('[FragmentsPanel] load error:', e);
    }
  }, [activeCardId, cardId]);

    // allFragments по видео открытого плеера: load() наполняет кэш только по медиа
  // активной карточки, а плеер может быть открыт на видео чужой карточки (шторка,
  // удаление фрагмента и т. п.). Фрагменты строятся к медиа — если кэша для этого
  // видео нет, догружаем напрямую по видео
  useEffect(() => {
    const vid = viewingMedia?.media?.id;
    if (vid == null || allFragments[vid]) return; // кэш есть — сервер не дёргаем
    let alive = true;
    fetch(`${API_URL}/api/video/media/${vid}/fragments`, { credentials: 'include' })
      .then(r => r.json())
      .then(j => { if (alive) setAllFragments(p => ({ ...p, [vid]: j.success ? j.data : [] })); })
      .catch(() => {});
    return () => { alive = false; };
  }, [viewingMedia?.media?.id, allFragments]);

  // перезагрузка при монтировании, смене карточки и при каждом изменении медиа (refreshKey)
  useEffect(() => { load(); }, [load, refreshKey]);

  // addFragment — сразу создаёт в БД пустой фрагмент видео; после перезагрузки
  // он появляется строкой с пустыми полями, дальше заполняем и жмём Сохранить
  const addFragment = async (videoId) => {
    try {
      await fetch(`${API_URL}/api/video/cards/${activeCardId}/fragments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ mediaFileId: videoId, start_time: null, end_time: null, thumbnail_time: null })
      });
      await load();
    } catch (err) {
      alert('Ошибка добавления фрагмента: ' + err.message);
    }
  };

  // addFragmentToEnd — создаёт пустой фрагмент в конце карточки, которой принадлежит
  // просматриваемый фрагмент (не обязательно текущая карточка панели), и сразу
  // открывает его в плеере. Роут тот же, что в addFragment, но с чужим cardId
  const addFragmentToEnd = async () => {
    const targetCardId = viewingMedia?.fragCardId ?? cardId;
    const videoId = viewingMedia?.media?.id;
    if (targetCardId == null || videoId == null) return;
    try {
      const r = await fetch(`${API_URL}/api/video/cards/${targetCardId}/fragments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ mediaFileId: videoId, start_time: null, end_time: null, thumbnail_time: null })
      });
      const j = await r.json();
      if (!j.success) throw new Error(j.error || 'ошибка сервера');
      await load();
      // id созданного фрагмента: из ответа роута; если бэкенд его не возвращает —
      // резерв: самый свежий (макс. id) фрагмент этой карточки у этого видео.
      // card_id досыпаем принудительно: если роут его не вернул, openFragment иначе
      // откатит владельца на активную карточку — и «Сохранить фрагмент» не появится
      // card_title досыпаем так же, как card_id: от него зависят тултипы кнопок пульта
      // («Сохранить фрагмент», «+ Фрагмент в карточку», «Удалить фрагмент»)
      let created = (j.data && j.data.id)
        ? { ...j.data, card_id: j.data.card_id ?? targetCardId, card_title: viewingMedia.fragCardTitle || j.data.card_title || null }
        : null;
      if (!created) {
        const rr = await fetch(`${API_URL}/api/video/media/${videoId}/fragments`, { credentials: 'include' });
        const jj = await rr.json();
        const list = (jj.success ? jj.data : []).filter(x => (x.card_id ?? cardId) === targetCardId);
        created = list.length ? list.reduce((m, x) => (x.id > m.id ? x : m)) : null;
      }
      if (created) {
        const startAt = await seedNewFragmentDraft(videoId, created.id);
        created = { ...created, start_time: startAt };
        openFragment(viewingMedia.media, created);
      }
    } catch (err) {
      alert('Ошибка добавления фрагмента: ' + err.message);
    }
  };

  // save — обновляет существующий фрагмент через PUT (роут сам чистит устаревший скрин).
  // Привязка медиа к карточке — только здесь, по явному «Сохранить фрагмент»:
  // до этого видео остаётся непривязанным, если админ не нашёл нужное место и ушёл
  const save = async (fragmentId) => {
    const d = drafts[fragmentId];
    setSavingId(fragmentId);
    try {
      await fetch(`${API_URL}/api/video/fragments/${fragmentId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          start_time: parse(d.start),
          end_time: parse(d.end),
          thumbnail_time: parse(d.thumb)
        })
      });
      // сохранённый фрагмент должен быть открытым в плеере — тогда известны
      // и его видео, и карточка-владелец; иначе привязать не на что
      if (viewingMedia?.fragmentId === fragmentId) {
        const linked = await ensureMediaLinked(viewingMedia.media.id, viewingMedia.fragCardId);
        if (!linked) return; // медиа не привязалось — списки не перечитываем
        // кэш фрагментов этого видео обновляем напрямую: load() наполняет его только
        // по медиа активной карточки, а сохранённое видео может быть чужим
        try {
          const rr = await fetch(`${API_URL}/api/video/media/${viewingMedia.media.id}/fragments`, { credentials: 'include' });
          const jj = await rr.json();
          if (jj.success) setAllFragments(p => ({ ...p, [viewingMedia.media.id]: jj.data }));
        } catch { /* кэш догрузится эффектом или следующим load() */ }
      }
      await load();
    } catch (err) {
      alert('Ошибка сохранения: ' + err.message);
    } finally {
      setSavingId(null);
    }
  };

  // removeFragment — удаляет фрагмент (бэкенд заодно чистит его файлы скринов)
  const removeFragment = async (fragmentId) => {
    if (!window.confirm('Удалить этот фрагмент?')) return;
    try {
      await fetch(`${API_URL}/api/video/fragments/${fragmentId}`, { method: 'DELETE', credentials: 'include' });
      await load();
    } catch (err) {
      alert('Ошибка удаления: ' + err.message);
    }
  };

  // quickFill — даблклик по «Эта карточка» в таймлайне: заполняет пустые таймкоды
  // фрагмента от конца предыдущего. Начало = конец предыдущего фрагмента + 1 сек
  // (чтобы не налегать на него); если предыдущего с заполненным концом нет — Начало = 00:00.
  // Конец = Начало + 7 сек, Скрин = Начало + 5 сек. Работает только по пустому «Началу» —
  // заполненные поля даблклик не затирает
  const quickFill = (f) => {
    const d = drafts[f.id] || {};
    if (d.start) return; // уже заполнено — не вмешиваемся

    // предыдущий фрагмент ищем среди ВСЕХ фрагментов этого видео (по всем карточкам):
    // сортируем по началу (пустые — в конец), идём от текущего назад и берём первый
    // с непустым end_time
    const sorted = (allFragments[f.media_file_id] || [])
      .slice()
      .sort((a, b) => ((a.start_time ?? Infinity) - (b.start_time ?? Infinity)) || (a.id - b.id));
    const idx = sorted.findIndex(x => x.id === f.id);
    let prevEnd = null;
    for (let i = idx - 1; i >= 0; i--) {
      if (sorted[i].end_time != null) { prevEnd = sorted[i].end_time; break; }
    }

    const start = prevEnd != null ? prevEnd + 1 : 0;
    setDrafts(p => ({
      ...p,
      [f.id]: { start: fmt(start), end: fmt(start + 7), thumb: fmt(start + 5) }
    }));
  };

    // handleStartChange — ввод «Начало». Две обязанности:
  // 1) если Конец и Скрин ещё пустые — подставляет Конец = Начало + 5 сек, Скрин = Начало + 2 сек;
  // 2) кламп: если Конец задан и оказался не больше нового Начала (Начало подвинули вправо,
  //    переехав через Конец) — Конец = Начало + 5 сек. Скрин при клампе не трогаем
  const handleStartChange = (f, value) => {
    setDrafts(p => ({ ...p, [f.id]: { ...p[f.id], start: value } }));

    const d = drafts[f.id] || {};
    // реагируем только на дописанное значение «мм:сс»/«чч:мм:сс»:
    // частичный ввод вроде «00:3» тоже парсится в секунды и дал бы ложные пересчёты
    if (!/^\d{1,2}:\d{2}(:\d{2})?$/.test(value)) return;
    const startSecs = parse(value);
    if (startSecs == null) return;

    // Кламп — раньше автоподстановки: он работает и для существующих фрагментов
    // с заполненными полями, которые автоподстановка не трогает
    const endSecs = parse(d.end);
    if (endSecs != null && endSecs <= startSecs) {
      setDrafts(p => ({ ...p, [f.id]: { ...p[f.id], end: fmt(startSecs + 5) } }));
      return;
    }

    // автоподстановка — только в пустые поля: если Конец или Скрин уже заполнены,
    // не вмешиваемся, чтобы не затирать ручные правки
    if (d.end || d.thumb) return;
    setDrafts(p => ({ ...p, [f.id]: { ...p[f.id], end: fmt(startSecs + 5), thumb: fmt(startSecs + 2) } }));
  };

    // handleThumbChange — ввод «Скрин»; если Конец задан и оказался меньше Скрина,
  // поднимаем Конец = Скрин + 1 сек. Срабатывает только когда Скрин перешагнул Конец:
  // уменьшение Скрина и ручная правка Конца не трогаются
  const handleThumbChange = (f, value) => {
    setDrafts(p => ({ ...p, [f.id]: { ...p[f.id], thumb: value } }));

    const d = drafts[f.id] || {};
    const thumb = parse(value);
    const end = parse(d.end);
    if (thumb == null || end == null) return; // Конец пустой — ограничивать нечем
    if (thumb > end) {
      setDrafts(p => ({ ...p, [f.id]: { ...p[f.id], end: fmt(thumb + 1) } }));
    }
  };

    // captureTo(field) — «захват»: текущее время плеера пишется в черновик поля фрагмента.
  // Пишется ТОЛЬКО захваченное поле — автоподстановку Конца/Скрина не трогаем:
  // при ручном захвате пользователь расставляет границы сам.
  // Клампы те же, что при ручном вводе: Конец <= Начало → Конец = Начало + 5;
  // Скрин > Конец → Конец = Скрин + 1
  const captureTo = (field) => {
    if (viewingMedia?.fragmentId == null) return;
    const fid = viewingMedia.fragmentId;
    // фрагмент может быть чужим (из легенды таймлайна): черновик сеется в onWatch,
    // так что пустого drafts здесь быть не должно — если нет нигде, тихо выходим
    if (!fragments.some(x => x.id === fid) && !drafts[fid]) return;
    const tRaw = liveTimeRef.current;
    if (tRaw == null) return; // timeupdate ещё не приходил (плеер не стартовал)
    const tSecs = Math.floor(tRaw);
    const t = fmt(tSecs);
    setDrafts(p => {
      const d = p[fid] || {};
      const next = { ...p, [fid]: { ...d, [field]: t } };
      if (field === 'start') {
        const endSecs = parse(d.end);
        if (endSecs != null && endSecs <= tSecs) next[fid].end = fmt(tSecs + 5);
      }
      if (field === 'thumb') {
        const endSecs = parse(d.end);
        if (endSecs != null && tSecs > endSecs) next[fid].end = fmt(tSecs + 1);
      }
      return next;
    });
  };

  // seekToField — кнопка второй колонки: перемотать плеер на значение поля черновика.
  // «→ Скрин» дополнительно ставит плеер на паузу — кадр для сверки.
  // Пустое/некорректное поле — тихий no-op
  const seekToField = (field) => {
    const d = drafts[viewingMedia?.fragmentId] || {};
    const t = parse(d[field]);
    if (t == null) return;
    seekNRef.current += 1;
    setSeekReq({ time: t, n: seekNRef.current, pause: field === 'thumb' });
  };

  // openFragment — открыть фрагмент в плеере (используется и таймлайном, и списком
  // фрагментов в панели). Чужому фрагменту сеем черновик из данных таймлайна/списка,
  // запоминаем карточку-владельца — от неё зависит и описание, и «Сохранить фрагмент»
  const openFragment = (v, f) => {
    // черновик сеем только если его ещё нет — читаем актуальное состояние внутри
    // setDrafts: closure-объект drafts мог устареть (например, seedNewFragmentDraft
    // только что положил черновик в шторке) — тогда сеяный затёрся бы пустым
    setDrafts(p => p[f.id] ? p : {
      ...p,
      [f.id]: {
        start: f.start_time != null ? fmt(f.start_time) : '',
        end: f.end_time != null ? fmt(f.end_time) : '',
        thumb: f.thumbnail_time != null ? fmt(f.thumbnail_time) : ''
      }
    });

    setVideoDuration(null); // новое видео — ждём свежий loadedmetadata
    setViewingMedia({
      media: v,
      fragment: { start_time: f.start_time ?? 0, end_time: f.end_time },
      fragmentId: f.id,
      fragCardId: f.card_id ?? cardId, // карточка-владелец фрагмента
      fragCardTitle: f.card_title || null
    });
    setShowCaptureBar(true);
  };

   // seedNewFragmentDraft — общий путь позиционирования нового пустого фрагмента
  // (пульт, шторка, выбор видео): Начало = конец самого позднего фрагмента ЭТОГО
  // видео + 1 сек (фрагментов нет — 0), черновик: Скрин = Начало + 5 сек,
  // Конец = Начало + 6 сек — админ уточняет от предложенного. Как в createCardInTree,
  // но охват — всё видео, а не раздел: фрагменты видео приходят одним запросом.
  // Фетчим напрямую, а не из allFragments: у только что выбранного из шторки видео
  // кэш мог не догрузиться. Черновик сеем ДО openFragment: тот заполняет
  // только пустой. Возвращает start_time нового фрагмента
  const seedNewFragmentDraft = async (videoId, fragmentId) => {
    let start = 0;
    try {
      const r = await fetch(`${API_URL}/api/video/media/${videoId}/fragments`, { credentials: 'include' });
      const j = await r.json();
      const ends = (j.success ? j.data : []).map(f => f.end_time).filter(t => t != null);
      if (ends.length) start = Math.max(...ends) + 1;
    } catch { /* нет списка — начнём с нуля */ }
    setDrafts(p => ({ ...p, [fragmentId]: { start: fmt(start), end: fmt(start + 6), thumb: fmt(start + 5) } }));
    return start;
  }; 

  // nudgeTime — сдвиг поля таймкода черновика на ±delta секунд (спиннеры у кнопок
  // «→ Начало/Конец/Скрин»). Работает по drafts, как и все правки пульта: кнопка
  // «Сохранить фрагмент» запишет результат в БД. Пустое поле считаем нулём,
  // в минус не уходим
  const nudgeTime = (field, delta) => {
    const fid = viewingMedia?.fragmentId;
    if (fid == null) return;
    setDrafts(p => {
      const cur = p[fid];
      if (!cur) return p;
      const v = (parse(cur[field] ?? '') ?? 0) + delta;
      return { ...p, [fid]: { ...cur, [field]: fmt(Math.max(0, v)) } };
    });
  };

  // switchCard — клик по карточке в дереве: она становится текущей для панели,
  // страница не покидается. Несохранённое описание предыдущей карточки — в БД.
  // Позиционирование: если у новой карточки есть фрагменты в видео, которое сейчас
  // в плеере, — открываем первый её фрагмент; иначе — первый фрагмент её первого видео
  const switchCard = async (c, sec, s) => {
    await saveDescIfDirty();
    setTreeSel({ semId: s.id, secId: sec.id });
    setActiveCardId(c.id);
    const curVid = viewingMedia?.media;
    if (curVid) {
      const own = (allFragments[curVid.id] || [])
        .filter(x => x.card_id === c.id)
        .sort((a, b) => ((a.start_time ?? Infinity) - (b.start_time ?? Infinity)) || (a.id - b.id));
      if (own.length) { openFragment(curVid, own[0]); return; }
    }
    try {
      const mr = await fetch(`${API_URL}/api/media/videocard/${c.id}`, { credentials: 'include' });
      const mj = await mr.json();
      const vids = (mj.success ? mj.data : []).filter(m => m.file_type === 'video');
      // приоритет — остаться на текущем видео пульта: ищем фрагменты карточки в нём
      const curVid = viewingMedia?.media ?? null;
      if (curVid) {
        const fj = await fetch(`${API_URL}/api/video/media/${curVid.id}/fragments`, { credentials: 'include' }).then(r => r.json());
        const own = (fj.success ? fj.data : []).filter(x => x.card_id === c.id)
          .sort((a, b) => ((a.start_time ?? Infinity) - (b.start_time ?? Infinity)) || (a.id - b.id));
        if (own.length) { openFragment(curVid, own[0]); return; } // то же видео, новый фрагмент
      }
      // в текущем видео фрагментов карточки нет — осознанный выбор видео (шторка ниже).
      // Шторку открываем и когда медиа у карточки нет вовсе: тогда в ней останутся
      // только «+ Фрагмент в текущем видео» и «Отмена»
      setVideoPick({ card: c, videos: vids });
    } catch (e) {
      console.error('[FragmentsPanel] switchCard error:', e);
    }
  };

  // pickVideo — выбрали видео карточки из шторки: позиционируемся на первый её фрагмент,
  // а если их нет — создаём пустой (пульту нужен контекст фрагмента) и открываем его
  const pickVideo = async (v) => {
    const card = videoPick?.card;
    setVideoPick(null);
    if (!card) return;
    try {
      const fj = await fetch(`${API_URL}/api/video/media/${v.id}/fragments`, { credentials: 'include' }).then(r => r.json());
      const own = (fj.success ? fj.data : []).filter(x => x.card_id === card.id)
        .sort((a, b) => ((a.start_time ?? Infinity) - (b.start_time ?? Infinity)) || (a.id - b.id));
      if (own.length) { openFragment(v, own[0]); return; }
      const fr = await fetch(`${API_URL}/api/video/cards/${card.id}/fragments`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
        body: JSON.stringify({ mediaFileId: v.id, start_time: null, end_time: null, thumbnail_time: null })
      });
      const j = await fr.json();
      if (!j.success) throw new Error(j.error || 'ошибка сервера');
      // card_id — принудительно: без него openFragment откатит владельца на активную
      // карточку, и «Сохранить фрагмент» для нового фрагмента не покажется
      const created = { ...(j.data || {}), card_id: (j.data && j.data.card_id) ?? card.id, card_title: card.title };
      const startAt = await seedNewFragmentDraft(v.id, created.id);
      openFragment(v, { ...created, start_time: startAt });
      setReloadTick(t => t + 1); // панель перечитает медиа/фрагменты карточки
    } catch (err) { alert('Ошибка: ' + err.message); }
  };

  // createFragmentInCurrentVideo — нарезка, не выходя из текущего видео: пустой фрагмент
  // карточки в нём. Привязку медиа НЕ делаем здесь: админ мог войти в видео, не найти
  // фрагмент и уйти — привязка произойдёт только при «Сохранить фрагмент»
  const createFragmentInCurrentVideo = async (card) => {
    const v = viewingMedia?.media;
    setVideoPick(null);
    if (!v) return;
    try {
      const fr = await fetch(`${API_URL}/api/video/cards/${card.id}/fragments`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
        body: JSON.stringify({ mediaFileId: v.id, start_time: null, end_time: null, thumbnail_time: null })
      });
      const j = await fr.json();
      if (!j.success) throw new Error(j.error || 'ошибка сервера');
      const created = { ...(j.data || {}), card_id: (j.data && j.data.card_id) ?? card.id, card_title: card.title };
      const startAt = await seedNewFragmentDraft(v.id, created.id);
      openFragment(v, { ...created, start_time: startAt });
      setReloadTick(t => t + 1); // панель перечитает медиа/фрагменты карточки
    } catch (err) { alert('Ошибка: ' + err.message); }
  };

  // стили кнопок панели захвата
  const capBtnStyle = { padding: '6px 10px', background: '#e3f2fd', color: '#007bff', border: '1px solid #90caf9', borderRadius: '4px', cursor: 'pointer', fontSize: '12px' };
  const capBtnGray = { ...capBtnStyle, background: '#f1f3f5', color: '#495057', borderColor: '#ced4da' };
  // черновик просматриваемого фрагмента — для подписей таймкодов на кнопках «→ …»
  const capDraft = drafts[viewingMedia?.fragmentId] || {};
    // название активной карточки для шапки описания: своя — из формы,
  // чужая — ищем в уже загруженных списках карточек дерева
  const treeCardTitle = activeCardId === String(cardId)
    ? cardTitle
    : Object.values(treeData.cards).flat().find(c => c.id === activeCardId)?.title || null;
  // заголовок шапки ОПИСАНИЯ: карточка из шторки — её title уже под рукой;
  // своя карточка — из формы; чужая — из title фрагмента или из списков дерева
  const descTargetTitle = videoPick && descTarget === String(videoPick.card.id)
    ? videoPick.card.title
    : descTarget === String(cardId)
      ? cardTitle
      : (descTarget === viewingMedia?.fragCardId && viewingMedia?.fragCardTitle)
        ? viewingMedia.fragCardTitle
        : Object.values(treeData.cards).flat().find(c => c.id === descTarget)?.title || null;

  // startPanelResize — ручной ресайз панели за грип в левом верхнем углу.
  // Панель якорится на правый-низ, грип двигает левый-верх: тянем влево/вниз — растёт.
  // Двойной клик по грипу возвращает исходный размер (см. onDoubleClick грипа)
  const PANEL_SIZE_DEFAULT = { w: 360, h: 520 };
  const startPanelResize = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const { w, h } = panelSize;
    const onMove = (ev) => {
      setPanelSize({
        // потолки согласованы с отступами панели (right: 20px, bottom: 8px):
        // высота — окно минус 8 снизу и 8 сверху, ширина — окно минус 20 справа и 8 слева
        w: Math.max(280, Math.min(window.innerWidth - 28, w - (ev.clientX - startX))),
        h: Math.max(150, Math.min(window.innerHeight - 34, h - (ev.clientY - startY)))
      });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <div style={{ marginTop: '20px', borderTop: '2px solid #dee2e6', paddingTop: '15px' }}>
      <style>{`
        .frag-legend {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          column-gap: 16px;
          rowGap: 4px;
          margin-top: 6px;
          font-size: 12px;
          color: #495057;
        }
        @media (max-width: 768px) {
          .frag-legend { grid-template-columns: 1fr; }
        }
      `}</style>
      <h4>Фрагменты видео (таймкоды и скрины)</h4>
      {videos.length === 0 ? (
        <div style={{ color: '#666', fontSize: '13px' }}>
          Нет привязанных видео. Добавьте видео через блок медиафайлов выше.
        </div>
      ) : videos.map((v, vi) => {
        // Порядок фрагментов — единый с витриной: по возрастанию таймкода начала.
        // Без сортировки SELECT из БД отдавал строки в непредсказуемом порядке
        const frags = fragments
          .filter(f => f.media_file_id === v.id)
          .sort((a, b) => (a.start_time || 0) - (b.start_time || 0));
        return (
          <div key={v.id} style={{ padding: '10px', borderBottom: '1px solid #dee2e6', marginTop: vi > 0 ? '28px' : 0 }}>
            <div style={{ fontWeight: 'bold', fontSize: '13px', marginBottom: '6px' }}>{v.file_name}</div>
            {frags.length === 0 && (
              <div style={{ color: '#666', fontSize: '12px', marginBottom: '6px' }}>Фрагментов пока нет.</div>
            )}
            {frags.map((f, idx) => {
              const d = drafts[f.id] || {};
              return (
                <div key={f.id} style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', padding: '6px 0' }}>
                  {/* Нумерация — порядок тот же, что на витрине (по таймкоду начала) */}
                  <div style={{ fontWeight: 'bold', color: '#007bff', minWidth: '32px', textAlign: 'center' }}>№{idx + 1}</div>
                  <span>Начало: <TimeCodeInput value={d.start || ''} onChange={v => handleStartChange(f, v)} /></span>
                  <span>Конец: <TimeCodeInput value={d.end || ''} onChange={v => setDrafts(p => ({ ...p, [f.id]: { ...p[f.id], end: v } }))} /></span>
                  <span>Скрин: <TimeCodeInput value={d.thumb || ''} onChange={v => handleThumbChange(f, v)} /></span>
                  {/* скрин показывается, когда заполнен таймкод «Скрин»;
                      картинка тянется с бэкенда — /api/video/thumb/:fragmentId/:time, там же ленивая генерация ffmpeg */}
                  {parse(d.thumb) != null && (
                    <img
                      src={`${API_URL}/api/video/thumb/${f.id}/${parse(d.thumb)}`}
                      alt=""
                      onClick={() => openFragment(v, f)}
                      title="Клик — просмотреть фрагмент видео"
                      style={{ height: '180px', borderRadius: '4px', border: '1px solid #ddd', cursor: 'pointer' }}
                    />
                  )}
                  <button onClick={() => save(f.id)} disabled={savingId === f.id} style={{ padding: '6px 12px', background: '#007bff', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer' }}>
                    {savingId === f.id ? '...' : 'Сохранить'}
                  </button>
                  <button onClick={() => removeFragment(f.id)} style={{ padding: '6px 12px', background: '#fff', color: '#dc3545', border: '1px solid #dc3545', borderRadius: '4px', cursor: 'pointer' }}>
                    Удалить
                  </button>
                </div>
              );
            })}
            <button onClick={() => addFragment(v.id)} style={{ padding: '4px 10px', backgroundColor: '#e3f2fd', color: '#007bff', border: '1px dashed #90caf9', borderRadius: '4px', cursor: 'pointer', fontSize: '12px', marginTop: '4px' }}>
              + Добавить фрагмент
            </button>
            {frags.length > 0 && (
              <FragmentTimeline
                frags={allFragments[v.id] || []}
                currentIds={new Set(fragments.filter(f => f.media_file_id === v.id).map(f => f.id))}
                duration={durations[v.id] || null}
                thumbUrl={(id, time) => (time != null ? `${API_URL}/api/video/thumb/${id}/${time}` : null)}
                onWatch={(f) => openFragment(v, f)}
                onQuickFill={quickFill}
              />
            )}
          </div>
        );
      })}

      {/* Просмотр фрагмента — реюз FragmentPlayer с витрины семинаров */}
      {viewingMedia && viewingMedia.media.file_type === 'video' && (
        <FragmentPlayer
          media={viewingMedia.media}
          fragment={viewingMedia.fragment}
          onClose={closePlayer}
          onTimeUpdate={handlePlayerTime}
          seekTo={seekReq}
          onDuration={setVideoDuration}
        />
      )}

      {/* Панель захвата таймкодов из плеера — поверх окна просмотра (z-index 10000).
          Кнопки пишут текущее время воспроизведения в черновик фрагмента;
          сохранение в БД — по-прежнему кнопкой «Сохранить» в строке фрагмента */}
      {viewingMedia && viewingMedia.fragmentId != null && showCaptureBar && (
        <div style={{
          position: 'fixed', right: '20px', bottom: '8px', zIndex: 10000,
          background: '#fff', border: '2px solid #007bff', borderRadius: '8px',
          padding: '10px 12px', boxShadow: '0 4px 16px rgba(0,0,0,0.25)',
          display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '13px',
          width: panelSize.w, height: panelSize.h,
          overflow: 'auto'
        }}>
          {/* Грип ресайза — левый верхний угол: тянуть мышкой, двойной клик — исходный размер */}
          <div
            onMouseDown={startPanelResize}
            onDoubleClick={() => setPanelSize(PANEL_SIZE_DEFAULT)}
            title="Потяните, чтобы изменить размер панели; двойной клик — вернуть исходный"
            style={{
              position: 'absolute', top: 0, left: 0, width: '18px', height: '18px',
              cursor: 'nwse-resize', zIndex: 3,
              background: 'repeating-linear-gradient(135deg, transparent 0 3px, #90caf9 3px 5px)',
              borderRadius: '8px 0 0 0'
            }}
          />
          {/* Шапка-бар: текущее время / длительность видео. sticky — не уезжает при скролле панели */}
          <div style={{
            background: '#e3f2fd', borderBottom: '1px solid #90caf9',
            margin: '-10px -12px 6px', padding: '8px 12px 8px 24px',
            position: 'sticky', top: '-10px', zIndex: 2,
            fontWeight: 'bold', fontSize: '15px', textAlign: 'center'
          }}>
            Захват таймкода: {liveTime != null ? fmt(Math.floor(liveTime)) : '—'} / {videoDuration != null ? fmt(Math.floor(videoDuration)) : '—'}
          </div>
          {/* имя текущего видео пульта: всегда на виду, без тултипов */}
          {viewingMedia?.media?.file_name && (
            <div style={{ color: '#6c757d', fontSize: '12px', textAlign: 'center' }}>
              Видео: {viewingMedia.media.file_name}
            </div>
          )}
          <div style={{ color: '#6c757d', fontSize: '12px' }}>
            {(drafts[viewingMedia.fragmentId] || {}).start || '—'} → {(drafts[viewingMedia.fragmentId] || {}).end || '—'} · скрин {(drafts[viewingMedia.fragmentId] || {}).thumb || '—'}
          </div>

          {/* Дерево: свёрнуто — хлебная крошка Семинар › Раздел › Карточка; плюсик раскрывает.
              Показываем текущий узел и его соседей сверху/снизу; клик по соседу раскрывает его,
              клик по чужой карточке — переход к её редактированию */}
          <div style={{ borderTop: '1px solid #dee2e6', paddingTop: '4px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <button
                onClick={() => setTreeShown(p => !p)}
                style={{ padding: '0 8px', background: '#f1f3f5', border: '1px solid #ced4da', borderRadius: '4px', cursor: 'pointer', fontSize: '13px', lineHeight: '18px' }}
                title="Показать/скрыть дерево семинаров"
              >
                {treeShown ? '−' : '+'}
              </button>
              <span style={{ fontSize: '12px', color: '#6c757d', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {[
                  (treeData.seminars || []).find(s => s.id === treeSel.semId)?.title,
                  (treeData.sections[treeSel.semId] || []).find(s => s.id === treeSel.secId)?.title,
                  treeCardTitle
                ].filter(Boolean).join(' › ') || 'Дерево недоступно (нет контекста карточки)'}
              </span>
            </div>
            {treeShown && treeData.seminars && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', marginTop: '4px', maxHeight: '220px', overflowY: 'auto', border: '1px solid #e9ecef', borderRadius: '4px', padding: '4px' }}>
                {treeData.seminars.map((s) => {
                  const semManuallyOpen = !!expandedTree['sem:' + s.id];
                  const semIsCur = treeSel.semId != null && s.id === treeSel.semId;
                  const semShow = semIsCur || isNeighbor(treeData.seminars, treeSel.semId, s.id) || semManuallyOpen;
                  if (!semShow) return null;
                  const semOpen = semIsCur || semManuallyOpen;
                  const secs = treeData.sections[s.id] || [];
                  return (
                    <div key={s.id} style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                      <div
                        onClick={() => {
                          setExpandedTree(p => ({ ...p, ['sem:' + s.id]: !p['sem:' + s.id] }));
                          setTreeSel(p => ({ ...p, semId: s.id }));
                          if (!treeData.sections[s.id]) fetchSectionsFor(s.id);
                        }}
                        style={{ cursor: 'pointer', color: semIsCur ? '#007bff' : '#495057', fontWeight: semIsCur ? 'bold' : 'normal' }}>
                        {semOpen ? '▾' : '▸'} {semIsCur ? '★ ' : ''}{s.title}
                      </div>
                      {semOpen && secs.map((sec) => {
                        const secManuallyOpen = !!expandedTree['sec:' + sec.id];
                        const secIsCur = treeSel.secId != null && sec.id === treeSel.secId;
                        // вручную раскрытый семинар показывает ВСЕ разделы; текущий (авто) —
                        // только текущий раздел и его соседей
                        const secShow = semManuallyOpen || secIsCur
                          || isNeighbor(secs, treeSel.secId, sec.id)
                          || secManuallyOpen;
                        if (!secShow) return null;
                        const secOpen = secIsCur || secManuallyOpen;
                        const cards = treeData.cards[sec.id] || [];
                        return (
                          <div key={sec.id} style={{ paddingLeft: '12px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                            <div
                              onClick={(e) => {
                                e.stopPropagation(); // клик по разделу не должен будить родительский семинар
                                setExpandedTree(p => ({ ...p, ['sec:' + sec.id]: !p['sec:' + sec.id] }));
                                setTreeSel({ semId: s.id, secId: sec.id });
                                if (!treeData.cards[sec.id]) fetchCardsFor(sec.id);
                              }}
                              style={{ cursor: 'pointer', color: secIsCur ? '#007bff' : '#495057', fontWeight: secIsCur ? 'bold' : 'normal' }}>
                              {secOpen ? '▾' : '▸'} {secIsCur ? '★ ' : ''}{sec.title}
                            </div>
                            {secOpen && (
                              <div style={{ paddingLeft: '12px', display: 'flex', flexDirection: 'column', gap: '1px' }}>
                                {cards.map((c) => {
                                  // текущая карточка в дереве — цель описания (открытый фрагмент
                                  // или активная карточка), как в шапке «Описание карточки: …»
                                  const cardIsCur = c.id === descTarget;
                                  const cardShow = secManuallyOpen || cardIsCur || isNeighbor(cards, descTarget, c.id);
                                  if (!cardShow) return null;
                                  return (
                                    <div key={c.id}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        if (cardIsCur) return;
                                        setVideoPick(null); // клик по дереву гасит шторку, как «Отмена»
                                        switchCard(c, sec, s); // карточка становится текущей в панели
                                      }}
                                      title={cardIsCur ? 'Карточка в фокусе панели' : 'Переключить панель на эту карточку'}
                                      style={{ cursor: cardIsCur ? 'default' : 'pointer', color: cardIsCur ? '#007bff' : '#495057', fontWeight: cardIsCur ? 'bold' : 'normal' }}>
                                      {cardIsCur ? '★ ' : '○ '}{c.title}
                                    </div>
                                  );
                                })}
                                {secManuallyOpen && (
                                  newCardFor === sec.id ? (
                                    <div style={{ display: 'flex', gap: '4px', paddingLeft: '12px' }}>
                                      <input
                                        value={newCardTitle}
                                        onChange={e => setNewCardTitle(e.target.value)}
                                        onKeyDown={e => { if (e.key === 'Enter') createCardInTree(sec.id, s.id); }}
                                        placeholder="Заголовок новой карточки"
                                        autoFocus
                                        style={{ flex: 1, minWidth: 0, padding: '2px 4px', border: '1px solid #ddd', borderRadius: '4px', fontSize: '12px' }}
                                      />
                                      <button onClick={() => createCardInTree(sec.id, s.id)} style={{ ...capBtnStyle, padding: '2px 6px' }} title="Создать карточку и открыть её в редакторе">✓</button>
                                      <button onClick={() => { setNewCardFor(null); setNewCardTitle(''); }} style={{ ...capBtnGray, padding: '2px 6px', color: '#dc3545', borderColor: '#dc3545' }}>✕</button>
                                    </div>
                                  ) : (
                                    <div onClick={(e) => { e.stopPropagation(); setNewCardFor(sec.id); }} style={{ cursor: 'pointer', color: '#007bff', paddingLeft: '12px', fontSize: '12px' }}>
                                      + Новая карточка
                                    </div>
                                  )
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          {/* Описание карточки — сверху и с воздухом. Шапка показывает, ЧЬЯ карточка:
              своя (эта карточка) или та, чей фрагмент открыт из легенды/бара */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <div style={{ fontWeight: 'bold' }}>
              Описание карточки{descTargetTitle ? `: ${descTargetTitle}` : ''}
            </div>
            <textarea
              value={descDraft}
              onChange={(e) => pushDescription(e.target.value)}
              placeholder="Заметки по ходу видео — попадут в описание карточки"
              rows={8}
              style={{ width: '100%', boxSizing: 'border-box', fontSize: '13px', lineHeight: 1.4, resize: 'vertical' }}
            />
            {descTarget === String(cardId) ? (
              <div style={{ color: '#6c757d', fontSize: '11px' }}>
                Правки зеркалятся в форму карточки; сохранение — кнопкой ниже, при закрытии плеера или переходе к другому фрагменту
              </div>
            ) : (
              <div style={{ color: '#856404', fontSize: '11px' }}>
                Это описание другой карточки — правки пойдут в её описание
              </div>
            )}
            <div style={{ display: 'flex', gap: '6px' }}>
              <button
                onClick={() => saveCardDescription(descSyncedForRef.current, descDraftRef.current)}
                disabled={!descDirty}
                style={{ ...capBtnStyle, flex: 1, opacity: descDirty ? 1 : 0.55, cursor: descDirty ? 'pointer' : 'default' }}
                title={`Сохранить описание карточки${descTargetTitle ? ` «${descTargetTitle}»` : ''}, не закрывая плеер`}
              >
                Сохранить описание карточки
              </button>
              <button
                onClick={() => { setRenameDraft(descTargetTitle || ''); setRenameOpen(true); }}
                disabled={descTarget == null}
                style={{ ...capBtnGray, whiteSpace: 'nowrap' }}
                title={`Переименовать карточку${descTargetTitle ? ` «${descTargetTitle}»` : ''}`}
              >
                ✎ Название
              </button>
            </div>
            {renameOpen && (
              <div style={{ display: 'flex', gap: '4px' }}>
                <input
                  value={renameDraft}
                  onChange={e => setRenameDraft(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') { if (renameCard(descTarget, renameDraft)) setRenameOpen(false); }
                    if (e.key === 'Escape') setRenameOpen(false);
                  }}
                  placeholder="Новое название карточки"
                  autoFocus
                  style={{ flex: 1, minWidth: 0, padding: '4px 6px', border: '1px solid #90caf9', borderRadius: '4px', fontSize: '13px' }}
                />
                <button
                  onClick={async () => { if (await renameCard(descTarget, renameDraft)) setRenameOpen(false); }}
                  style={{ ...capBtnStyle, padding: '4px 8px' }}
                  title="Сохранить новое название"
                >✓</button>
                <button onClick={() => setRenameOpen(false)} style={{ ...capBtnGray, padding: '4px 8px', color: '#dc3545', borderColor: '#dc3545' }} title="Отменить переименование">✕</button>
              </div>
            )}
          </div>
          {/* Осознанный выбор видео: у карточки нет фрагментов в текущем видео.   ШТОРКА
              Текущее видео пульта — viewingMedia.media: оно открыто в плеере */}
          {videoPick && (
            <div style={{ border: '1px solid #90caf9', borderRadius: '6px', padding: '8px', background: '#f8fbff', display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <div style={{ fontWeight: 'bold', fontSize: '13px' }}>
                У карточки «{videoPick.card.title}» нет фрагментов в текущем видео
                {viewingMedia?.media ? (
                  <> «{viewingMedia.media.file_name}»</>
                ) : (
                  <> (видео закрыто)</>
                )}{videoPick.videos.length ? '. С каким видео работаем?' : ', и медиафайлов у карточки нет'}
              </div>
              {videoPick.videos.length === 0 && (
                <div style={{ color: '#6c757d', fontSize: '12px' }}>
                  Можно нарезать фрагмент в текущем видео — привязка медиа к карточке
                  произойдёт при «Сохранить фрагмент»
                </div>
              )}
              {videoPick.videos.map(v => (
                <button key={v.id} onClick={() => pickVideo(v)} style={capBtnStyle}
                  title={`Переключить пульт на это видео; если у карточки нет в нём фрагментов — создастся пустой`}>
                  {v.file_name}
                </button>
              ))}
              {viewingMedia?.media && (
                <button onClick={() => createFragmentInCurrentVideo(videoPick.card)} style={capBtnGray}
                  title={`Создать пустой фрагмент карточки «${videoPick.card.title}» в видео «${viewingMedia.media.file_name}» (плеер останется на нём). Привязка медиа — при «Сохранить фрагмент»`}>
                  + Фрагмент в текущем видео
                </button>
              )}
              <button onClick={() => setVideoPick(null)} style={capBtnGray}
                title="Переключить панель на карточку, не меняя видео и не создавая фрагментов; список видео карточки можно открыть позже кликом по её фрагменту или через «+ Фрагмент в текущем видео»">
                Отмена — просто переключиться
              </button>
            </div>
          )}
          {/* при открытой шторке кнопки захвата скрыты: они работают с фрагментом,
              а решение о видео ещё не принято */}
          {!videoPick && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
            <button onClick={() => captureTo('start')} style={capBtnStyle} title="Записать текущее время плеера в поле «Начало»">Начало ← плеер</button>
            <div style={{ display: 'flex', gap: '4px', alignItems: 'stretch' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
                <button onClick={() => nudgeTime('start', 1)} title="+1 сек"
                  style={{ ...capBtnGray, flex: 1, padding: '0 8px', margin: 0, fontSize: '9px', lineHeight: '1.1' }}>▲</button>
                <button onClick={() => nudgeTime('start', -1)} title="−1 сек"
                  style={{ ...capBtnGray, flex: 1, padding: '0 8px', margin: 0, fontSize: '9px', lineHeight: '1.1' }}>▼</button>
              </div>
              <button onClick={() => seekToField('start')} style={{ ...capBtnGray, flex: 1 }} title="Перемотать плеер на время из поля «Начало» (воспроизведение продолжается)">→ Начало {capDraft.start || '—'}</button>
            </div>
            <button onClick={() => captureTo('thumb')} style={capBtnStyle} title="Записать текущее время плеера в поле «Скрин»; если Скрин перешагнул Конец — Конец = Скрин + 1 сек">Скрин ← плеер</button>
            <div style={{ display: 'flex', gap: '4px', alignItems: 'stretch' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
                <button onClick={() => nudgeTime('thumb', 1)} title="+1 сек"
                  style={{ ...capBtnGray, flex: 1, padding: '0 8px', margin: 0, fontSize: '9px', lineHeight: '1.1' }}>▲</button>
                <button onClick={() => nudgeTime('thumb', -1)} title="−1 сек"
                  style={{ ...capBtnGray, flex: 1, padding: '0 8px', margin: 0, fontSize: '9px', lineHeight: '1.1' }}>▼</button>
              </div>
              <button onClick={() => seekToField('thumb')} style={{ ...capBtnGray, flex: 1 }} title="Перемотать плеер на время из поля «Скрин» и поставить на паузу — сверить кадр">→ Скрин {capDraft.thumb || '—'}</button>
            </div>
            <button onClick={() => captureTo('end')} style={capBtnStyle} title="Записать текущее время плеера в поле «Конец»">Конец ← плеер</button>
            <div style={{ display: 'flex', gap: '4px', alignItems: 'stretch' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
                <button onClick={() => nudgeTime('end', 1)} title="+1 сек"
                  style={{ ...capBtnGray, flex: 1, padding: '0 8px', margin: 0, fontSize: '9px', lineHeight: '1.1' }}>▲</button>
                <button onClick={() => nudgeTime('end', -1)} title="−1 сек"
                  style={{ ...capBtnGray, flex: 1, padding: '0 8px', margin: 0, fontSize: '9px', lineHeight: '1.1' }}>▼</button>
              </div>
              <button onClick={() => seekToField('end')} style={{ ...capBtnGray, flex: 1 }} title="Перемотать плеер на время из поля «Конец» (воспроизведение продолжается)">→ Конец {capDraft.end || '—'}</button>
            </div>
            {/* Сохранить фрагмент — всегда, пока открыт фрагмент: пульт — рабочая
                поверхность нарезки, и для карточки, выбранной в дереве, форма на странице
                черновик не отражает. Роут один (по id фрагмента), drafts — общее состояние,
                так что сохранение из пульта не конфликтует с формой карточки.
                Зелёный фон — чтобы главную кнопку нарезки было видно издалека */}
            <button
              onClick={() => save(viewingMedia.fragmentId)}
              disabled={savingId === viewingMedia.fragmentId}
              style={{ ...capBtnGray, background: '#28a745', borderColor: '#28a745', color: '#fff' }}
              title={`Сохранить таймкоды этого фрагмента${viewingMedia.fragCardTitle ? ` карточки «${viewingMedia.fragCardTitle}»` : ''}${viewingMedia.media?.file_name ? ` — видео «${viewingMedia.media.file_name}»` : ''} в БД; карточка-владелец не меняется; привязка медиа к карточке — здесь`}
            >
              {savingId === viewingMedia.fragmentId ? '...' : 'Сохранить фрагмент'}
            </button>           
          </div>
          )}

          {/* CRUD фрагментов этого видео: список всех фрагментов с переходом по клику
              (сортировка как на витрине — по таймкоду начала), добавление в конец
              карточки текущего фрагмента, удаление текущего */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', maxHeight: '160px', overflow: 'auto', borderTop: '1px solid #dee2e6', paddingTop: '6px' }}>
            {(allFragments[viewingMedia.media.id] || [])
              .slice()
              .sort((a, b) => ((a.start_time ?? Infinity) - (b.start_time ?? Infinity)) || (a.id - b.id))
              .map((fr, i) => {
                const isCur = fr.id === viewingMedia.fragmentId;
                const isOwn = (fr.card_id ?? activeCardId) === activeCardId;
                return (
                  <div key={fr.id}
                    onClick={() => openFragment(viewingMedia.media, fr)}
                    title="Открыть фрагмент в плеере и переключить панель на него"
                    style={{
                      cursor: 'pointer', padding: '3px 6px', borderRadius: '4px', fontSize: '12px',
                      background: isCur ? '#e3f2fd' : 'transparent',
                      color: isCur ? '#007bff' : '#495057',
                      fontWeight: isCur ? 'bold' : 'normal'
                    }}>
                    №{i + 1} · {fr.start_time != null ? fmt(fr.start_time) : '—'} — {fr.end_time != null ? fmt(fr.end_time) : '—'} · {isOwn ? 'эта карточка' : (fr.card_title || 'другая карточка')}
                  </div>
                );
              })}
          </div>
          {/* Нижние кнопки — по две в строке; при открытой шторке скрыты */}
          {!videoPick && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
            <button onClick={addFragmentToEnd} style={capBtnStyle}
              title={`Создать пустой фрагмент в конце карточки «${viewingMedia.fragCardTitle || 'этой карточки'}»${viewingMedia.media?.file_name ? ` в видео «${viewingMedia.media.file_name}»` : ''} и сразу открыть его в плеере`}>
              + Фрагмент в карточку
            </button>
            <button
              onClick={async () => {
                if (viewingMedia.fragmentId == null) return;
                const t = viewingMedia.fragment;
                const label = t && t.start_time != null
                  ? ` (${fmt(t.start_time)} — ${t.end_time != null ? fmt(t.end_time) : '…'})`
                  : '';
                const cardPart = viewingMedia.fragCardTitle ? ` карточки «${viewingMedia.fragCardTitle}»` : '';
                const vidPart = viewingMedia.media?.file_name ? ` из видео «${viewingMedia.media.file_name}»` : '';
                if (!window.confirm(`Удалить текущий фрагмент${cardPart}${label}${vidPart}?`)) return;
                const deletedId = viewingMedia.fragmentId;
                const video = viewingMedia.media;
                await removeFragment(deletedId);
                setDrafts(p => { const q = { ...p }; delete q[deletedId]; return q; }); // черновик удалённого — в утиль
                // пульт не закрываем никогда: закрытие — только прямой кнопкой плеера.
                // Открываем ПОСЛЕДНИЙ оставшийся фрагмент этого видео (по таймкоду начала)
                try {
                  const rr = await fetch(`${API_URL}/api/video/media/${video.id}/fragments`, { credentials: 'include' });
                  const jj = await rr.json();
                  const fresh = jj.success ? jj.data : [];
                  // свежий список сразу в кэш: удалённый фрагмент не должен доживать в списке
                  setAllFragments(p => ({ ...p, [video.id]: fresh }));
                  const rest = fresh.slice()
                    .sort((a, b) => ((a.start_time ?? Infinity) - (b.start_time ?? Infinity)) || (a.id - b.id));
                  if (rest.length) { openFragment(video, rest[rest.length - 1]); return; }
                } catch { /* список не дожился — плеер остаётся на всём видео */ }
                // фрагментов в видео не осталось вовсе: плеер остаётся открытым на всём
                // видео, панель скрыта (нарезать нечего — нет фрагмента); новый фрагмент —
                // через «+ Фрагмент в текущем видео» шторки или страницу карточки
                setVideoDuration(null);
                setViewingMedia({ media: video, fragment: { start_time: 0, end_time: null }, fragmentId: null, fragCardTitle: null });
              }}
              style={{ ...capBtnGray, color: '#dc3545', borderColor: '#dc3545' }}
              title={`Удалить текущий фрагмент${viewingMedia.fragCardTitle ? ` карточки «${viewingMedia.fragCardTitle}»` : ''}${viewingMedia.media?.file_name ? ` — видео «${viewingMedia.media.file_name}»` : ''} (вместе с его скрином); пульт остаётся открытым — откроется первый оставшийся фрагмент видео`}>
              Удалить фрагмент
            </button>
            <button
              onClick={() => setViewingMedia(m => ({ ...m, fragment: { start_time: 0, end_time: null } }))}
              style={capBtnGray}
              title={`Плеер фрагмента играет только [Начало..Конец]; для захвата границ за их пределами${viewingMedia.media?.file_name ? ` — всё видео «${viewingMedia.media.file_name}»` : ''}`}
            >
              Смотреть всё видео
            </button>
            <button onClick={() => setShowCaptureBar(false)} style={capBtnGray}>Скрыть панель</button>
          </div>
          )}
        </div>
      )}
    </div>
  );
}

