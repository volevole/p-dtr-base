// SeminarsViewPage.js — витрина видео-семинаров для конечного пользователя.
// mode="app" — внутри Ларчика (сайдбар, список всех семинаров);
// mode="public" — публичный просмотр по выпущенной ссылке (срок проверяет сервер).
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import API_URL from './config/api';
import MediaViewer from './MediaViewer';
import { SUBSCRIPTION_PLANS } from './utils/appLogic';
import { renderRichText } from './components/RichText';

// секунды → «мм:сс»
const fmtTime = (s) => {
  if (s == null) return '00:00';
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.round(s % 60)).padStart(2, '0')}`;
};

// форматирование размера файла для показа в плеере
const formatFileSize = (bytes) => {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
};


// Превью медиа для витрины: картинка — превью Я.Диска; документ — заглушка;
// видео — скрин 1-го фрагмента этого видео в карточке (или заглушка)
const mediaPreviewUrl = (item, fragments) => {
  if (item.file_type === 'video') {
    const f = (fragments || [])
      .filter(fr => fr.media_file_id === item.id && fr.thumbnail_time != null)
      .sort((a, b) => a.thumbnail_time - b.thumbnail_time)[0];
    return f
      ? `${API_URL}/api/video/thumb/${f.id}/${f.thumbnail_time}`
      : `${API_URL}/api/video/poster/${item.id}/0`; // постер по нулевому кадру
  }
  if (item.file_type === 'image') {
    // Прокси надёжнее прямых ссылок: сервер сам получает свежую ссылку на каждый запрос,
    // истёкшие подписи Я.Диска не страшны. Прямая ссылка — запасной путь.
    if (item.file_url) return `${API_URL}/api/curl-proxy-image?url=${encodeURIComponent(item.file_url)}&size=L`;
    if (item.thumbnail_url) return item.thumbnail_url;
  }
  return null;
};


const placeholderIcon = (item) => {
  if (item.file_type === 'video') return '🎬';
  if (item.file_type === 'document') return '📄';
  return '📎';
};

// Заглушка вместо превью
const MediaPlaceholder = ({ height, fontSize }) => (
  <div style={{
    height: height, width: '100%', borderRadius: '6px', border: '1px solid #dee2e6',
    backgroundColor: '#f1f3f5', display: 'flex', alignItems: 'center', justifyContent: 'center',
    fontSize: fontSize, color: '#adb5bd'
  }}>
    🎬
  </div>
);

// FragmentPlayer — плеер фрагмента: старт с «Начала», стоп на «Конце»,
// переключатель «Фрагмент / Целиком» — без перезагрузки видео.
// Показывает описание медиа и мета-инфу (размер, дата) — вместо имени файла
// onTimeUpdate — опциональный колбэк: (currentTime) на каждом timeupdate.
// Не передан — молчит, поведение плеера не меняется (нужен панели захвата таймкодов).
// seekTo = { time, n } — опциональная команда «перемотать на время» (n — счётчик,
// чтобы повторный seek на то же время тоже срабатывал); не передан — молчит
// onDuration — опциональный колбэк: длительность видео (сек) после загрузки метаданных
export function FragmentPlayer({ media, fragment, onClose, onTimeUpdate, seekTo, onDuration }) {
  const [full, setFull] = useState(false);
  const videoRef = useRef(null);

  // перемотка на начало фрагмента — при загрузке метаданных и при возврате из «целиком»
  useEffect(() => {
    const v = videoRef.current;
    if (!v || full || !fragment) return;
    const seek = () => { v.currentTime = fragment.start_time || 0; };
    if (v.readyState >= 1) seek();
    else v.addEventListener('loadedmetadata', seek, { once: true });
  }, [full, fragment]);

  // seekTo: { time, n, pause } — команда «перемотать на время» от панели захвата.
  // n — счётчик вызовов, чтобы повторный seek на то же время тоже срабатывал;
  // pause — поставить на паузу после перемотки (для «→ Скрин»: сверить кадр).
  // В режиме фрагмента перемотка на время >= Конец приведёт к авто-паузе
  // (штатный стоп фрагмента) — для просмотра за границами есть «Смотреть всё видео»
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !seekTo || seekTo.time == null) return;
    v.currentTime = seekTo.time;
    if (seekTo.pause) v.pause();
  }, [seekTo]);

  // стоп на «Конце» фрагмента; опциональный колбэк получает время всегда —
  // и в режиме «целиком», и без фрагмента (панель захвата живёт на этих событиях)
  const handleTimeUpdate = () => {
    const v = videoRef.current;
    if (!v) return;
    if (onTimeUpdate) onTimeUpdate(v.currentTime);
    if (full || !fragment) return;
    if (fragment.end_time != null && v.currentTime >= fragment.end_time) v.pause();
  };

  // «12.5 МБ · 28.11.2026, 19:31» — размер и дата из БД вместо неинформативного имени файла
  const metaLine = [
    media.file_size ? formatFileSize(media.file_size) : null,
    media.created_at ? new Date(media.created_at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' }) : null
  ].filter(Boolean).join(' · ');

  return (
    <div style={{
      position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.85)', zIndex: 2000,
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '15px'
    }} onClick={onClose}>
      <div style={{ maxWidth: '900px', width: '100%' }} onClick={e => e.stopPropagation()}>
        <video
          ref={videoRef}
          src={`${API_URL}/api/video/stream/${media.id}`}
          controls
          autoPlay
          onLoadedMetadata={(e) => { if (onDuration) onDuration(e.target.duration); }}
          onTimeUpdate={handleTimeUpdate}
          style={{ width: '100%', maxHeight: '70vh', borderRadius: '8px', backgroundColor: '#000' }}
        />
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', marginTop: '10px', flexWrap: 'wrap' }}>
          <div style={{ color: '#fff', flex: 1, minWidth: '200px' }}>
            {fragment && !full && (
              <div style={{ fontWeight: 'bold', fontSize: '15px', marginBottom: '4px' }}>
                Фрагмент {fmtTime(fragment.start_time)} — {fmtTime(fragment.end_time)}
              </div>
            )}
            {media.description && (
              <div style={{ fontSize: '14px', lineHeight: 1.4, whiteSpace: 'pre-wrap' }}>
                {media.description}
              </div>
            )}
            {metaLine && (
              <div style={{ fontSize: '12px', color: '#adb5bd', marginTop: '2px' }}>
                {metaLine}
              </div>
            )}
          </div>
          {fragment && (
            <button onClick={() => setFull(f => !f)} style={{
              padding: '6px 14px', background: '#007bff', color: '#fff', border: 'none',
              borderRadius: '4px', cursor: 'pointer'
            }}>
              {full ? 'Вернуться к фрагменту' : 'Смотреть целиком'}
            </button>
          )}
          <button onClick={onClose} style={{
            padding: '6px 14px', background: '#fff', color: '#333', border: 'none',
            borderRadius: '4px', cursor: 'pointer'
          }}>
            Закрыть ✕
          </button>
        </div>
      </div>
    </div>
  );
}


// Карточка в ленте: название, крупная главная картинка (медиа №1),
// мелкие доп-медиа (№2+), кнопка «Раскрыть описание»
function FeedCard({ card, expanded, onToggleExpand, onOpenMedia, forceExpand, onTitleClick, cardNumber }) {

  const sorted = [...(card.media || [])].sort(
    (a, b) => (a.display_order ?? 1e9) - (b.display_order ?? 1e9)
  );
  const [main, ...rest] = sorted;

  const mainPreview = main ? mediaPreviewUrl(main, card.fragments) : null;
  const mainIsDoc = main && main.file_type === 'document';

  // Миниатюра фрагмента — кликабельный тайл с таймкодом.
  // Используется и для главного видео, и для видео из доп-медиа
  const FragmentThumb = ({ video, fr }) => (
    <div
      onClick={() => onOpenMedia(video, card, fr)}
      title={`Фрагмент ${fmtTime(fr.start_time)} — ${fmtTime(fr.end_time)}`}
      style={{ cursor: 'pointer', width: '150px', height: '100px', overflow: 'hidden', border: '1px solid #dee2e6', borderRadius: '6px', position: 'relative' }}
    >
      <img
        src={`${API_URL}/api/video/thumb/${fr.id}/${fr.thumbnail_time ?? fr.start_time}`}
        alt={`Фрагмент ${fmtTime(fr.start_time)}`}
        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
      />
      <div style={{
        position: 'absolute', bottom: '4px', left: '4px',
        background: 'rgba(0,0,0,0.75)', color: '#fff',
        border: '1px solid rgba(255,255,255,0.6)',
        borderRadius: '4px', fontSize: '11px', padding: '1px 6px', lineHeight: 1.2
      }}>
        ▶ {fmtTime(fr.start_time)}
      </div>
    </div>
  );

  // Фрагменты видео по id файла, порядок — по таймкоду начала (как в редакторе);
  // skipFirst — первый фрагмент уже виден в превью самого видео
  const fragmentsOf = (video, { skipFirst = false } = {}) =>
    video && video.file_type === 'video'
      ? (card.fragments || [])
          .filter(fr => fr.media_file_id === video.id)
          .sort((a, b) => (a.start_time || 0) - (b.start_time || 0))
          .slice(skipFirst ? 1 : 0)
      : [];


  // Блок с описанием — общий для обеих раскладок
  const descriptionBlock = card.description && (
    <>
      {/* В режиме 3 описания всегда раскрыты — кнопка не нужна, сворачивать нечего */}
      {!forceExpand && (
        <button onClick={onToggleExpand} style={{
          padding: '4px 10px', background: '#e3f2fd', color: '#007bff',
          border: '1px solid #90caf9', borderRadius: '4px', cursor: 'pointer', fontSize: '12px'
        }}>
          {expanded ? '− Свернуть описание' : '+ Раскрыть описание'}
        </button>
      )}
      {(expanded || forceExpand) && (
        <div style={{
          marginTop: '10px', padding: '10px', backgroundColor: '#f8f9fa',
          borderRadius: '6px', fontSize: '14px', lineHeight: 1.5,
          textAlign: 'left'
        }}>
          {renderRichText(card.description)}
        </div>
      )}
    </>
  );

  return (
    <div style={{
      backgroundColor: '#fff', borderRadius: '10px', border: '1px solid #e9ecef',
      padding: '15px', marginBottom: '15px', boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
    }}>
      <h3
        onClick={onTitleClick}
        style={{
          margin: '0 0 10px', fontSize: '17px', textAlign: 'left',
          cursor: onTitleClick ? 'pointer' : 'default'
        }}
      >
        {cardNumber && (
          <span style={{ color: '#6c757d', fontWeight: 'normal', marginRight: '6px' }}>
            {cardNumber}.
          </span>
        )}
        {card.title}
        {onTitleClick && (
          <span style={{
            fontSize: '12px', fontWeight: 'normal', color: '#6c757d',
            marginLeft: '8px', whiteSpace: 'nowrap'
          }}>
            ▲ свернуть
          </span>
        )}
      </h3>

      {main && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'flex-start' }}>
          {/* Левая колонка: главная картинка. На узких экранах переносится вниз сама (flexWrap) */}
          <div
            onClick={() => onOpenMedia(main, card)}
            style={{ cursor: 'pointer', flex: '1 1 320px', minWidth: '280px', maxWidth: '560px' }}
          >
            {mainPreview ? (
              <div style={{ position: 'relative' }}>
                <img
                  src={mainPreview}
                  alt={main.file_name}
                  style={{
                    width: '100%', maxHeight: '420px', objectFit: 'cover', display: 'block',
                    borderRadius: main.file_type === 'video' ? '8px' : '0'
                  }}
                />
                {main.file_type === 'video' && (
                  <div style={{
                    position: 'absolute', bottom: '4px', left: '4px',
                    background: 'rgba(0,0,0,0.75)', color: '#fff',
                    border: '1px solid rgba(255,255,255,0.6)',
                    borderRadius: '4px', fontSize: '11px', padding: '1px 6px', lineHeight: 1.2
                  }}>
                    {fragmentsOf(main).length > 0
                      ? `▶ ${fmtTime(fragmentsOf(main)[0].start_time)}`
                      : '🎬 Видео'}
                  </div>
                )}
              </div>
            ) : mainIsDoc ? (
              <div style={{
                height: '200px', borderRadius: '8px', border: '1px solid #dee2e6', backgroundColor: '#f8f9fa',
                display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '48px'
              }}>
                📄
              </div>
            ) : (
              <div style={{
                height: '260px', borderRadius: '8px', border: '1px solid #dee2e6', backgroundColor: '#f1f3f5',
                display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '56px'
              }}>
                {placeholderIcon(main)}
              </div>
            )}
          </div>

          {/* Правая колонка: доп-медиа + кнопка описания */}
          <div style={{ flex: '1 1 220px', minWidth: '200px', maxWidth: '420px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {fragmentsOf(main, { skipFirst: true }).length > 0 && (
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {fragmentsOf(main, { skipFirst: true }).map(fr => (
                  <FragmentThumb key={fr.id} video={main} fr={fr} />
                ))}
              </div>
            )}


            {rest.length > 0 && (
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {rest.map(m => {
                  const preview = mediaPreviewUrl(m, card.fragments);
                  const videoFragments = fragmentsOf(m, { skipFirst: true });
                  return (
                    <React.Fragment key={m.id}>
                      <div
                        onClick={() => onOpenMedia(m, card)}
                        style={{ cursor: 'pointer', width: '150px', height: '100px', overflow: 'hidden', border: '1px solid #dee2e6', borderRadius: m.file_type === 'video' ? '6px' : '0' }}
                      >
                        {preview ? (
                          <div style={{ position: 'relative', width: '100%', height: '100%' }}>
                            <img src={preview} alt={m.file_name}
                              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                            {m.file_type === 'video' && (
                              <div style={{
                                position: 'absolute', bottom: '4px', left: '4px',
                                background: 'rgba(0,0,0,0.75)', color: '#fff',
                                border: '1px solid rgba(255,255,255,0.6)',
                                borderRadius: '4px', fontSize: '11px', padding: '1px 6px', lineHeight: 1.2
                              }}>
                                {fragmentsOf(m).length > 0
                                  ? `▶ ${fmtTime(fragmentsOf(m)[0].start_time)}`
                                  : '🎬 Видео'}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div style={{
                            width: '100%', height: '100%', backgroundColor: '#f1f3f5',
                            display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '28px'
                          }}>
                            {placeholderIcon(m)}
                          </div>
                        )}
                      </div>
                      {/* Фрагменты видео из доп-медиа: первый уже в миниатюре самого видео,
                          остальные — отдельными тайлами. Раньше они терялись, если видео
                          не было главным */}
                      {videoFragments.map(fr => (
                        <FragmentThumb key={fr.id} video={m} fr={fr} />
                      ))}
                    </React.Fragment>
                  );
                })}
              </div>
            )}
            {descriptionBlock}
          </div>
        </div>
      )}

      {/* Карточка без медиа — вертикальная раскладка */}
      {!main && descriptionBlock}
    </div>
  );
}


export default function SeminarsViewPage({ mode = 'app' }) {
  const navigate = useNavigate();
  const { id } = useParams(); // id семинара для публичного режима

  const [seminars, setSeminars] = useState(null);      // список (mode="app")
  const [feed, setFeed] = useState(null);              // скелет семинара
  const [loadError, setLoadError] = useState(false);   // семинар не найден / ошибка загрузки

  const [activeSectionId, setActiveSectionId] = useState(null);
  const [expandedCards, setExpandedCards] = useState({});
  const [viewingMedia, setViewingMedia] = useState(null); // { media, fragment }
  const scrollRef = useRef(null);
  const sectionRefs = useRef({});
  const isProgrammaticScroll = useRef(false);
  const [searchParams] = useSearchParams();
  const linkExpiration = searchParams.get('expiration'); // 'дд-мм-гггг' из тела ссылки
  const [requestSent, setRequestSent] = useState(false);
  const [demoUsed, setDemoUsed] = useState(false);
  const [demoGranted, setDemoGranted] = useState(false);  // демо уже выдавалось
  const [demoPending, setDemoPending] = useState(false);  // заявка на демо уже есть
  const [demoSent, setDemoSent] = useState(false);


  // ===== Режимы отображения ленты =====
  // 1 — только заголовки (аккордеон), 2 — карточки с кнопкой раскрытия (по умолчанию),
  // 3 — карточки с всегда раскрытыми описаниями
  const [viewMode, setViewModeRaw] = useState(() => Number(localStorage.getItem('seminarsViewMode')) || 2);
  const setViewMode = (m) => {
    setViewModeRaw(m);
    localStorage.setItem('seminarsViewMode', String(m));
    if (m === 1) setOpenAccordionId(null);
  };
  const [openAccordionId, setOpenAccordionId] = useState(null);
    // Выпадающее меню панели: Назад + три режима + свернуть меню
  const [menuOpen, setMenuOpen] = useState(false);
  // Рефы на обёртки карточек режима 1 — для восстановления позиции скролла при сворачивании
  const cardWrapRefs = useRef({});

  // Открыть карточку режима 1: раскрыть её и сразу развернуть описание
  const openAccordionCard = (cardId) => {
    setOpenAccordionId(cardId);
    setExpandedCards(p => ({ ...p, [cardId]: true }));
  };

  // Свернуть карточку режима 1. Позиция заголовка запоминается ДО сворачивания,
  // а после перерисовки восстанавливается — иначе на телефоне браузер
  // «пересаживает» скролл на якорь, и пользователь теряет место в ленте
  const collapseAccordionCard = (cardId) => {
    const el = cardWrapRefs.current[cardId];
    const topBefore = el ? el.getBoundingClientRect().top : null;
    setOpenAccordionId(null);
    requestAnimationFrame(() => {
      const el2 = cardWrapRefs.current[cardId];
      if (!el2 || topBefore == null || !scrollRef.current) return;
      const delta = el2.getBoundingClientRect().top - topBefore;
      if (delta) scrollRef.current.scrollTop += delta;
    });
  };

  // Узкий экран: на телефонах в кнопках разделов оставляем текст только у первых трёх
  const [isNarrow, setIsNarrow] = useState(() => window.innerWidth < 640);
  useEffect(() => {
    const onResize = () => setIsNarrow(window.innerWidth < 640);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);



  // загрузка списка или фида в зависимости от режима
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      // Сброс прошлого состояния: компонент живёт и на /seminars, и на /seminars/:id,
      // без сброса экран покупки «прилипает» и не даёт вернуться к списку
      setLoadError(null);
      setFeed(null);
      setRequestSent(false);
      setDemoUsed(false);
      setDemoGranted(false);
      setDemoPending(false);
      setDemoSent(false);
      try {

        if (mode === 'public') {
          if (!id) return;          
          const res = await fetch(`${API_URL}/api/video/public/link/${id}/feed`);
          const data = await res.json();
          if (!cancelled) {
            if (data.success) setFeed(data.data);
            // 410 — ссылка выпущена, но срок вышел; остальное — кривая/удалённая ссылка
            else setLoadError(res.status === 410 ? 'expired' : true);
          }
        } else if (id) {
          const res = await fetch(`${API_URL}/api/video/seminars/${id}/feed`, { credentials: 'include' });
          if (res.status === 401) {
            if (!cancelled) setLoadError('auth');
            return;
          }
          const data = await res.json();
          if (!cancelled) {
            if (data.success) setFeed(data.data);
            else if (res.status === 403) setLoadError('needs_subscription');
            else setLoadError(true);
          }
        } else {
          const res = await fetch(`${API_URL}/api/video/seminars/view`, { credentials: 'include' });
          if (res.status === 401) {
            if (!cancelled) setLoadError('auth');
            return;
          }
          const data = await res.json();
          if (!cancelled && data.success) setSeminars(data.data);
        }
      } catch (e) {
        console.error('[SeminarsView] load error:', e);
        if (!cancelled) setLoadError(true);
      }
    };

    load();
    return () => { cancelled = true; };
  }, [mode, id]);

  // Проверка «был ли уже демо-доступ» — только когда показан экран покупки
  useEffect(() => {
    if (loadError !== 'needs_subscription') return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_URL}/api/subscriptions/demo-check/${id}`, { credentials: 'include' });
        const data = await res.json();
        if (!cancelled && data.success) {
          setDemoGranted(!!data.data.granted);
          setDemoPending(!!data.data.request_exists && !data.data.granted);
          setDemoUsed(!!data.data.request_exists || !!data.data.granted);
        }
      } catch (e) {
        console.error('[SeminarsView] demo-check error:', e);
      }
    })();
    return () => { cancelled = true; };
  }, [loadError, id]);



  // активный раздел — по позиции скролла (последняя секция, чей заголовок выше середины)
  const handleScroll = useCallback(() => {
    if (isProgrammaticScroll.current || !feed) return;
    const container = scrollRef.current;
    if (!container) return;
    const midline = container.getBoundingClientRect().top + 150;
    let current = null;
    for (const sec of feed.sections) {
      const el = sectionRefs.current[sec.id];
      if (el && el.getBoundingClientRect().top <= midline) current = sec.id;
    }
    setActiveSectionId(current);
  }, [feed]);

  // переход к разделу по кнопке липкой панели
  const goToSection = (sectionId) => {
    const el = sectionRefs.current[sectionId];
    if (!el) return;
    isProgrammaticScroll.current = true;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setActiveSectionId(sectionId);
    setTimeout(() => { isProgrammaticScroll.current = false; }, 700);
  };

  const handleBack = () => {
    setFeed(null);
    if (mode === 'app') navigate('/seminars');
  };

  // клик по медиа: видео — плеер фрагментов, картинки/документы — MediaViewer.
  // Третий аргумент — конкретный фрагмент (клик по миниатюре фрагмента);
  // без него видео открывается на первом фрагменте, как раньше.
  const handleOpenMedia = (media, card, fragment = undefined) => {
    if (media.file_type === 'video') {
      if (fragment === undefined) {
        fragment = (card.fragments || [])
          .filter(f => f.media_file_id === media.id && f.start_time != null)
          .sort((a, b) => (a.start_time || 0) - (b.start_time || 0))[0] || null;
      }
      setViewingMedia({ media, fragment });
    } else {
      setViewingMedia({ media, fragment: null });
    }
  };


  // Сессия истекла — просим перелогиниться, как на сетке приёмов
  if (loadError === 'auth') {
    return (
      <div style={{ padding: '50px', textAlign: 'center' }}>
        <div style={{ fontSize: '42px', marginBottom: '15px' }}>🔑</div>
        <h2 style={{ marginBottom: '10px' }}>Нужно войти заново</h2>
        <div style={{ color: '#6c757d', marginBottom: '20px' }}>
          Сессия истекла. Войдите, чтобы продолжить.
        </div>
        <button onClick={() => navigate('/login')}
          style={{ padding: '10px 24px', background: '#007bff', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '15px' }}>
          Войти
        </button>
      </div>
    );
  }

  // Экран покупки: семинар существует, но доступа нет
  if (loadError === 'needs_subscription') {
    return (
      <div style={{ padding: '50px', textAlign: 'center', maxWidth: '480px', margin: '0 auto' }}>
        <div style={{ fontSize: '42px', marginBottom: '15px' }}>🔒</div>
        <h2 style={{ marginBottom: '10px' }}>Семинар доступен по подписке</h2>
        <div style={{ color: '#495057', marginBottom: '8px', fontSize: '15px' }}>
          Подписка на семинар — <b>{SUBSCRIPTION_PLANS.seminar.priceRub} ₽</b>, бессрочно.
        </div>
        <div style={{ color: '#6c757d', marginBottom: '20px', fontSize: '14px' }}>
          {requestSent
            ? 'Заявка отправлена. Администратор активирует подписку и вы получите доступ.'
            : demoSent
              ? 'Заявка на демо отправлена. Администратор активирует демо-доступ (8 дней), после можно оформить подписку.'
              : 'Оставьте заявку — администратор подтвердит оплату и откроет доступ. Можно сначала взять демо-доступ на 8 дней.'}
        </div>
        <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
          {!requestSent && (
            <button
              onClick={async () => {
                try {
                  const res = await fetch(`${API_URL}/api/subscriptions/requests`, {
                    method: 'POST',
                    credentials: 'include',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ plan_code: 'seminar', seminar_id: id })
                  });
                  if (res.ok) setRequestSent(true);
                } catch (e) { console.error('[SeminarsView] request error:', e); }
              }}
              style={{
                padding: '10px 24px', background: '#007bff', color: '#fff',
                border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '15px'
              }}
            >
              Запросить подписку
            </button>
          )}
          <button
            disabled={demoUsed}
            onClick={async () => {
              if (demoUsed) return;
              const ok = window.confirm(`Взять демо-доступ на ${SUBSCRIPTION_PLANS.seminar_demo.durationDays} дней?\n\nАдминистратор проверит заявку и откроет доступ. Позже, после окончания срока Вашего демо-доступа, Вам можно будет оформить подписку — ${SUBSCRIPTION_PLANS.seminar.priceRub} ₽, бессрочно.`);
              if (!ok) return;
              try {
                const res = await fetch(`${API_URL}/api/subscriptions/requests`, {
                  method: 'POST',
                  credentials: 'include',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ plan_code: 'seminar_demo', seminar_id: id })
                });
                if (res.ok) {
                  setDemoSent(true);
                } else {
                  const err = await res.json().catch(() => ({}));
                  alert(err.error || `Не удалось отправить заявку (код ${res.status})`);
                }
              } catch (e) {
                console.error('[SeminarsView] demo request error:', e);
                alert('Не удалось отправить заявку — сервер недоступен. Подробности в консоли.');
              }
            }}
            style={{
              padding: '10px 24px',
              background: demoUsed ? '#e9ecef' : '#6f42c1',
              color: demoUsed ? '#6c757d' : '#fff',
              border: 'none', borderRadius: '6px',
              cursor: demoUsed ? 'default' : 'pointer', fontSize: '15px'
            }}
          >
            Запросить демо-доступ
          </button>
        </div>
        {demoUsed && (
          <div style={{ color: '#842029', fontSize: '13px', marginTop: '8px' }}>
            {demoGranted
              ? 'У вас уже был демо-доступ на этот семинар'
              : 'Заявка на демо-доступ уже отправлена — администратор её обработает'}
          </div>
        )}
        <div style={{ marginTop: '15px' }}>
          <button onClick={handleBack} style={{
            padding: '6px 14px', background: 'none', color: '#007bff',
            border: 'none', cursor: 'pointer', fontSize: '14px'
          }}>
            ← К списку семинаров
          </button>
        </div>
      </div>
    );
  }

  // ===== Список семинаров (только mode="app") =====
  if (mode === 'app' && !feed) {
    return (
      <div style={{ padding: '20px' }}>
        <h2>Семинары</h2>
        {!seminars ? (
          <div>Загрузка...</div>
        ) : seminars.length === 0 ? (
          <div style={{ color: '#666' }}>Семинаров пока нет.</div>
        ) : (
          seminars.map(s => (
            <div key={s.id}
              onClick={() => navigate(`/seminars/${s.id}`)}
              style={{
                backgroundColor: '#fff', border: '1px solid #e9ecef', borderRadius: '10px',
                padding: '15px', marginBottom: '12px', cursor: 'pointer',
                boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
                textAlign: 'left'
              }}
              onMouseEnter={e => e.currentTarget.style.borderColor = '#90caf9'}
              onMouseLeave={e => e.currentTarget.style.borderColor = '#e9ecef'}
            >
              <h3 style={{ margin: '0 0 6px', color: '#007bff' }}>
                {s.title} {s.has_access === false && <span title="Требуется подписка">🔒</span>}
              </h3>
              {s.description && (
                <div style={{ color: '#495057', fontSize: '14px', marginBottom: '8px' }}>{s.description}</div>
              )}
              <div style={{ fontSize: '12px', color: '#6c757d', textAlign: 'center' }}>
                 разделов : {s.section_count}·  карточек : {s.card_count}·  медиа : {s.media_count}·{' '}
                {new Date(s.created_at).toLocaleDateString('ru-RU')}
              </div>

            </div>
          ))
        )}
        {viewingMedia && viewingMedia.fragment === null && viewingMedia.media.file_type !== 'video' && (
          <div style={{ position: 'fixed', inset: 0, zIndex: 2000, backgroundColor: '#000' }}>
            <MediaViewer media={viewingMedia.media} onClose={() => setViewingMedia(null)} />
          </div>
        )}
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

    // ===== Просмотр семинара (оба режима) =====
  if (loadError === 'expired') {
    // Ссылка была выпущена, но срок её действия истёк — отдельный экран
    return (
      <div style={{ padding: '50px', textAlign: 'center' }}>
        <div style={{ fontSize: '42px', marginBottom: '15px' }}>⏰</div>
        <h2 style={{ marginBottom: '10px' }}>Срок действия ссылки истёк</h2>
        <div style={{ color: '#6c757d' }}>
          Обратитесь к организатору семинара за новой ссылкой.
        </div>
      </div>
    );
  }
  if (loadError) {
    // НеFOUND: кривая ссылка, снятая публикация или ошибка сети — честный экран вместо «Загрузка...»
    return (
      <div style={{ padding: '50px', textAlign: 'center' }}>
        <div style={{ fontSize: '42px', marginBottom: '15px' }}>🤷‍♂️</div>
        <h2 style={{ marginBottom: '10px' }}>Семинар не найден</h2>
        <div style={{ color: '#6c757d', marginBottom: '20px' }}>
          Ссылка устарела или повреждена. Проверьте, не потерялись ли символы в адресе.
        </div>
        {mode === 'app' && (
          <button
            onClick={() => navigate('/seminars')}
            style={{ padding: '8px 16px', background: '#007bff', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer' }}
          >
            К списку семинаров
          </button>
        )}
      </div>
    );
  }


  if (!feed) return <div style={{ padding: '50px', textAlign: 'center' }}>Загрузка...</div>;


  const seminar = feed.seminar;
  const menuItemStyle = {
    textAlign: 'left', padding: '8px 12px', fontSize: '14px',
    border: 'none', borderRadius: '6px', cursor: 'pointer',
    backgroundColor: '#fff', color: '#495057'
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Липкая панель навигации */}
      <div style={{
        position: 'sticky', top: 0, zIndex: 100, backgroundColor: '#fff',
        borderBottom: '1px solid #dee2e6', padding: '6px 15px', flexShrink: 0
      }}>
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: '10px' }}>
          {/* Слева оставляем место под кнопку сайдбара Ларчика — заголовок начинается правее,
              в две строки (line-clamp 2) */}
          <div style={{
            fontWeight: 'bold', fontSize: '15px', flex: 1, paddingLeft: '50px',
            lineHeight: 1.25,
            display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2,
            overflow: 'hidden'
          }}>
            {seminar.title}
            {activeSectionId && (
              <span style={{ fontWeight: 'normal', color: '#6c757d', fontSize: '13px' }}>
                {' '}— {feed.sections.find(s => s.id === activeSectionId)?.title}
              </span>
            )}
          </div>
          <button onClick={() => setMenuOpen(p => !p)} title="Меню" style={{
            background: 'none', border: 'none', cursor: 'pointer',
            fontSize: '22px', color: '#495057', padding: '4px 8px', lineHeight: 1,
            flexShrink: 0, position: 'relative', zIndex: 201
          }}>
            ⋮
          </button>

          {/* Прозрачная плёнка на весь экран: ловит клик мимо меню и закрывает его */}
          {menuOpen && (
            <div
              onClick={() => setMenuOpen(false)}
              style={{ position: 'fixed', inset: 0, zIndex: 199 }}
            />
          )}

          {menuOpen && (
            <div style={{
              position: 'absolute', top: '100%', right: 0, zIndex: 200,
              backgroundColor: '#fff', border: '1px solid #dee2e6', borderRadius: '8px',
              boxShadow: '0 4px 12px rgba(0,0,0,0.15)', padding: '8px',
              display: 'flex', flexDirection: 'column', gap: '6px', minWidth: '220px'
            }}>
              {mode === 'app' && (
                <button onClick={() => { setMenuOpen(false); handleBack(); }} style={menuItemStyle}>
                  ← К списку семинаров
                </button>
              )}
              {[
                { id: 1, label: '☰ Только заголовки' },
                { id: 2, label: '▦ Карточки' },
                { id: 3, label: '▤ Карточки с описаниями' },
              ].map(m => (
                <button key={m.id}
                  onClick={() => { setViewMode(m.id); setMenuOpen(false); }}
                  style={{
                    ...menuItemStyle,
                    background: viewMode === m.id ? '#e3f2fd' : '#fff',
                    color: viewMode === m.id ? '#007bff' : '#495057',
                    fontWeight: viewMode === m.id ? 'bold' : 'normal'
                  }}
                >
                  {m.label}
                </button>
              ))}
            </div>
          )}
        </div>
        {feed.sections.length > 0 && (
          <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '2px' }}>
            {feed.sections.map((sec, i) => {
              // Длина подписи: на десктопе все до 30 символов, активная до 50;
              // на телефоне активная до 15, соседние (до и после активного) до 10,
              // остальные — только номер раздела
              const activeIdx = feed.sections.findIndex(s => s.id === activeSectionId);
              const isActive = sec.id === activeSectionId;
              // Пока активный раздел не определён (верх ленты, до первого клика),
              // считаем «активной зоной» первые три кнопки — иначе на телефоне
              // панель выглядит столбиком цифр
              const fallbackZone = activeIdx === -1 && i < 3;
              const maxLen = !isNarrow
                ? (isActive ? 50 : 30)
                : (isActive
                    ? 15
                    : (activeIdx !== -1 && Math.abs(i - activeIdx) === 1) || fallbackZone
                      ? 10
                      : 0);
              const label = maxLen > 0
                ? `${i + 1}. ${sec.title.length > maxLen ? sec.title.slice(0, maxLen).trimEnd() + '…' : sec.title}`
                : String(i + 1);
              return (
                <button key={sec.id} onClick={() => goToSection(sec.id)} title={sec.title}
                  style={{
                    padding: '2px 8px', fontSize: '11px', whiteSpace: 'nowrap', cursor: 'pointer',
                    flexShrink: 0,
                    borderRadius: '14px',
                    background: isActive ? '#007bff' : '#e9ecef',
                    color: isActive ? '#fff' : '#495057',
                    border: 'none'
                  }}>
                  {label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Скроллируемая лента карточек */}
      <div ref={scrollRef} onScroll={handleScroll}
        style={{ flex: 1, overflowY: 'auto', padding: '15px', backgroundColor: '#f8f9fa' }}>
        {mode === 'public' && linkExpiration && (
          <div style={{
            padding: '8px 12px', backgroundColor: '#fff3cd', border: '1px solid #ffe08a',
            borderRadius: '6px', marginBottom: '15px', fontSize: '14px', color: '#664d03'
          }}>
            📅 Семинар доступен по ссылке до {linkExpiration.split('-').reverse().join('.')}
          </div>
        )}
        {seminar.description && (
          <div style={{ color: '#495057', fontSize: '14px', marginBottom: '15px', textAlign: 'left' }}>
            {seminar.description}
          </div>
        )}
        {feed.sections.length === 0 && (
          <div style={{ color: '#666' }}>В семинаре пока нет разделов.</div>
        )}
        {feed.sections.map((sec, i) => (
          <div key={sec.id} ref={el => (sectionRefs.current[sec.id] = el)} style={{ scrollMarginTop: '110px' }}>
            <h2 style={{
              fontSize: '19px', margin: '18px 0 10px', color: '#004085',
              textAlign: 'left', fontWeight: 'bold',
              padding: '6px 10px', backgroundColor: '#e7f1ff', borderRadius: '6px'
            }}>
              {i + 1}. {sec.title}
            </h2>
            {sec.description && (
              <div style={{ color: '#6c757d', fontSize: '13px', marginBottom: '10px', textAlign: 'left' }}>
                {sec.description}
              </div>
            )}
            {sec.cards.length === 0 && (
              <div style={{ color: '#999', fontSize: '13px', marginBottom: '10px' }}>Карточек пока нет.</div>
            )}    
            {/* Отображение карточек в разных режимах */}
            {sec.cards.map((card, j) => {
              const cardNumber = `${i + 1}.${j + 1}`;
              if (viewMode === 1) {
                const isOpen = openAccordionId === card.id;
                return (
                  <div key={card.id}
                    ref={el => (cardWrapRefs.current[card.id] = el)}
                    style={{ scrollMarginTop: '110px' }}
                  >
                    {isOpen ? (
                      <FeedCard
                        card={card}
                        cardNumber={cardNumber}
                        expanded={!!expandedCards[card.id]}
                        onToggleExpand={() => setExpandedCards(p => ({ ...p, [card.id]: !p[card.id] }))}
                        onTitleClick={() => collapseAccordionCard(card.id)}
                        onOpenMedia={handleOpenMedia}
                      />
                    ) : (
                      <div
                        onClick={() => openAccordionCard(card.id)}
                        style={{
                          backgroundColor: '#fff', border: '1px solid #dee2e6', borderRadius: '8px',
                          padding: '12px 15px', marginBottom: '8px', cursor: 'pointer',
                          fontSize: '14px', fontWeight: 'bold', color: '#212529',
                          textAlign: 'left'
                        }}
                      >
                        {cardNumber}. {card.title}
                      </div>
                    )}
                  </div>
                );
              }
              return (
                <FeedCard
                  key={card.id}
                  card={card}
                  cardNumber={cardNumber}
                  expanded={viewMode === 3 ? true : !!expandedCards[card.id]}
                  forceExpand={viewMode === 3}
                  onToggleExpand={() => setExpandedCards(p => ({ ...p, [card.id]: !p[card.id] }))}
                  onOpenMedia={handleOpenMedia}
                />
              );
            })}
          </div>
        ))}

        {mode === 'public' && (
          <div style={{
            marginTop: '20px', padding: '20px', backgroundColor: '#e7f1ff',
            border: '1px solid #b6d4fe', borderRadius: '10px', textAlign: 'center'
          }}>
            <div style={{ fontWeight: 'bold', marginBottom: '8px' }}>
              Понравился семинар?
            </div>
            <div style={{ fontSize: '14px', color: '#495057', marginBottom: '12px' }}>
              Зарегистрируйтесь — и смотрите его из Ларчика, с доступом к приёмам и клиентской базе.
            </div>
            <button onClick={() => navigate('/register')} style={{
              padding: '10px 24px', background: '#007bff', color: '#fff',
              border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '15px'
            }}>
              Зарегистрироваться
            </button>
          </div>
        )}
      </div>

      {/* Оверлеи */}

      {viewingMedia && viewingMedia.media.file_type === 'video' && (
        <FragmentPlayer
          media={viewingMedia.media}
          fragment={viewingMedia.fragment}
          onClose={() => setViewingMedia(null)}
        />
      )}
      {viewingMedia && viewingMedia.media.file_type !== 'video' && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 2000, backgroundColor: '#000' }}>
          <MediaViewer media={viewingMedia.media} onClose={() => setViewingMedia(null)} />
        </div>
      )}
    </div>
  );
}
