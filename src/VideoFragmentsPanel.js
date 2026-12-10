// VideoFragmentsPanel.js — таймкоды фрагментов видео в карточке семинара
import React, { useState, useEffect, useCallback } from 'react';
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


// VideoFragmentsPanel — панель управления фрагментами всех видео, привязанных к карточке.
// У каждого видео свой блок, внутри блока — сколько угодно фрагментов (строк таймкодов).
// fragments — массив всех фрагментов карточки; drafts — черновики полей по id фрагмента.
// refreshKey — счётчик изменений медиа из CardEditPage: инкремент вызывает повторную загрузку
export default function VideoFragmentsPanel({ cardId, refreshKey = 0 }) {
  const [videos, setVideos] = useState([]);
  const [fragments, setFragments] = useState([]); // все фрагменты карточки
  const [drafts, setDrafts] = useState({}); // { [fragmentId]: {start, end, thumb} }
  const [savingId, setSavingId] = useState(null); // какой фрагмент сейчас сохраняется
  const [viewingMedia, setViewingMedia] = useState(null); // { media, fragment } — открыт в FragmentPlayer

  // Esc закрывает просмотрщик фрагмента
  useEffect(() => {
    if (!viewingMedia) return;
    const onKey = (e) => { if (e.key === 'Escape') setViewingMedia(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewingMedia]);


  // load — тянет привязанные видео и все фрагменты карточки; черновики полей —
  // из существующих значений (только для фрагментов, у которых черновик ещё не заводили)
  const load = useCallback(async () => {
    try {
      const [mediaRes, fragRes] = await Promise.all([
        fetch(`${API_URL}/api/media/videocard/${cardId}`, { credentials: 'include' }).then(r => r.json()),
        fetch(`${API_URL}/api/video/cards/${cardId}/fragments`, { credentials: 'include' }).then(r => r.json())
      ]);
      const vids = (mediaRes.success ? mediaRes.data : []).filter(m => m.file_type === 'video');
      setVideos(vids);
      const frags = fragRes.success ? fragRes.data : [];
      setFragments(frags);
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
  }, [cardId]);

  // перезагрузка при монтировании, смене карточки и при каждом изменении медиа (refreshKey)
  useEffect(() => { load(); }, [load, refreshKey]);

  // addFragment — сразу создаёт в БД пустой фрагмент видео; после перезагрузки
  // он появляется строкой с пустыми полями, дальше заполняем и жмём Сохранить
  const addFragment = async (videoId) => {
    try {
      await fetch(`${API_URL}/api/video/cards/${cardId}/fragments`, {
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

  // save — обновляет существующий фрагмент через PUT (роут сам чистит устаревший скрин)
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

  return (
    <div style={{ marginTop: '20px', borderTop: '2px solid #dee2e6', paddingTop: '15px' }}>
      <h4>Фрагменты видео (таймкоды и скрины)</h4>
      {videos.length === 0 ? (
        <div style={{ color: '#666', fontSize: '13px' }}>
          Нет привязанных видео. Добавьте видео через блок медиафайлов выше.
        </div>
      ) : videos.map(v => {
        // Порядок фрагментов — единый с витриной: по возрастанию таймкода начала.
        // Без сортировки SELECT из БД отдавал строки в непредсказуемом порядке
        const frags = fragments
          .filter(f => f.media_file_id === v.id)
          .sort((a, b) => (a.start_time || 0) - (b.start_time || 0));
        return (
          <div key={v.id} style={{ padding: '10px', borderBottom: '1px dashed #ddd' }}>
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
                      onClick={() => setViewingMedia({
                        media: v,
                        fragment: { start_time: parse(d.start) ?? 0, end_time: parse(d.end) }
                      })}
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
          </div>
        );
      })}

      {/* Просмотр фрагмента — реюз FragmentPlayer с витрины семинаров */}
      {viewingMedia && viewingMedia.media.file_type === 'video' && (
        <FragmentPlayer
          media={viewingMedia.media}
          fragment={viewingMedia.fragment}
          onClose={() => setViewingMedia(null)}
        />
      )}
    </div>
  );
}

