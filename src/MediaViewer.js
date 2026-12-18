// MediaViewer.js - упрощённая версия для всех режимов
import React, { useState, useEffect, useRef } from 'react';
import API_URL, { config } from './config/api';
import { Document, Page, pdfjs } from 'react-pdf';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';

// Кеш blob-ссылок: media_id -> blobUrl. Живёт, пока открыта страница —
// один и тот же файл не перекачивается при каждом открытии плеера.
//const blobCache = new Map();
import blobCache from './components/mediaBlobCache';  //это общий кэщ, используется и из ричТекст

// 👈 Тот же воркер, что и в TestRefreshLinks.js
//pdfjs.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;
// берём своё, а не внешнее
pdfjs.GlobalWorkerOptions.workerSrc = `${process.env.PUBLIC_URL}/pdf.worker.min.js`;


function MediaViewer({ media, onClose }) {
  const [imageError, setImageError] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const [audioError, setAudioError] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [blobUrl, setBlobUrl] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);

  const [scale, setScale] = useState(1);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });

  const handleZoomIn = () => setScale(prev => Math.min(prev + 0.5, 5));
  const handleZoomOut = () => setScale(prev => Math.max(prev - 0.5, 1));
  const handleReset = () => { setScale(1); setPosition({ x: 0, y: 0 }); };

  const [numPages, setNumPages] = useState(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [showInfo, setShowInfo] = useState(true);

  // Страховка: если blob из кеша оказался мёртвым — один раз перекачиваем из storage
  const retryRef = useRef(false);
  const videoRetryCountRef = useRef(0);   // другой счётчик попыток
  const [reloadKey, setReloadKey] = useState(0);

  const onDocumentLoadSuccess = ({ numPages }) => {
    setNumPages(numPages);
  };

  console.log('[MediaViewer] Component rendered with media:', media?.file_name);

  const handleMouseDown = (e) => {
    if (scale > 1) {
      setIsDragging(true);
      setDragStart({ x: e.clientX - position.x, y: e.clientY - position.y });
    }
  };

  const handleMouseMove = (e) => {
    if (isDragging && scale > 1) {
      setPosition({ x: e.clientX - dragStart.x, y: e.clientY - dragStart.y });
    }
  };

  const handleMouseUp = () => setIsDragging(false);

  const handleTouchStart = (e) => {
    if (scale > 1 && e.touches.length === 1) {
      setIsDragging(true);
      setDragStart({ x: e.touches[0].clientX - position.x, y: e.touches[0].clientY - position.y });
    }
  };

  const handleTouchMove = (e) => {
    if (isDragging && scale > 1 && e.touches.length === 1) {
      setPosition({ x: e.touches[0].clientX - dragStart.x, y: e.touches[0].clientY - dragStart.y });
    }
  };

  const handleTouchEnd = () => setIsDragging(false);

  useEffect(() => {
    setIsMobile(/iPhone|iPad|iPod|Android/i.test(navigator.userAgent));
  }, []);

    // Закрытие по Escape — только когда оверлей открыт с кнопкой закрытия (onClose передан)
  useEffect(() => {
    if (!onClose) return;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

    // Страховка повторной попытки: сбрасывается только при смене просматриваемого файла,
    // а не при каждом вызове loadFile (иначе повторная попытка перевооружает сама себя)
    useEffect(() => {
    retryRef.current = false;
    videoRetryCountRef.current = 0;   // <-- добавленная строка
  }, [media.id]);


  // Упрощённая загрузка файла — всегда через blob для embed, для остальных — прямая ссылка
     useEffect(() => {
    const loadFile = async () => {
      const publicUrl = media.public_url;
      const mode = config.YANDEX_DISK_MODE;

      console.log('[MediaViewer] loadFile called', { mode, file_name: media.file_name });


      // 0. Кеш blob'ов — только для лёгких файлов (картинки, PDF)
      if (blobCache.has(media.public_url)) {
        setBlobUrl(blobCache.get(media.public_url));
        return;
      }

      // 0.5 Видео: прямой стриминг с бэкенда.
      // Браузер сам запрашивает куски через Range и играет по мере поступления —
      // в память попадают только буферы по ходу воспроизведения, а не весь файл.
      const isVideoFile = media.file_type === 'video' || /\.(mp4|webm|mov|avi|mkv)$/i.test(media.file_name || '');
      if (isVideoFile) {
        console.log('[MediaViewer] видео — прямой стриминг с бэкенда');
        // try=N — уникальный URL на каждую попытку: новый URL заставляет <video>
        // начать чистую загрузку, а не переиспользовать состояние после ошибки
        setBlobUrl(`${API_URL}/api/video/stream/${media.id}?try=${reloadKey}`);
        return;
      }
  

      // ===== РЕЖИМ EMBED =====
      if (mode === 'embed' && publicUrl) {
        setLoading(true);
        setLoadError(false);
        try {
          const apiUrl = `https://cloud-api.yandex.net/v1/disk/public/resources/download?public_key=${encodeURIComponent(publicUrl)}`;
          const response = await fetch(apiUrl);
          const data = await response.json();
          if (!data.href) throw new Error('Не удалось получить прямую ссылку');
          const fileResponse = await fetch(data.href);
          const blob = await fileResponse.blob();
          const url = URL.createObjectURL(blob);
          blobCache.set(media.public_url, url);
          setBlobUrl(url);
        } catch (err) {
          console.error('MediaViewer - Error loading file:', err);
          setLoadError(true);
        } finally {
          setLoading(false);
        }
        return;
      }

      // ===== РЕЖИМ CURL =====
      if (mode === 'curl' && publicUrl) {
        setLoading(true);
        setLoadError(false);
        try {
          const proxyUrl = `${API_URL}/api/curl-proxy-file?url=${encodeURIComponent(publicUrl)}&size=M`;
          const response = await fetch(proxyUrl);
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const blob = await response.blob();
          const url = URL.createObjectURL(blob);
          blobCache.set(media.public_url, url);
          setBlobUrl(url);
        } catch (err) {
          console.error('MediaViewer - Error loading file in curl mode:', err);
          setLoadError(true);
        } finally {
          setLoading(false);
        }
        return;
      }

      // ===== РЕЖИМ LEGACY =====
      setBlobUrl(media.file_url || media.public_url);
    };

    loadFile();

    return () => {
      // blob'ы живут в blobCache и переиспользуются — здесь ничего не отзываем
    };
  }, [media.id, media.public_url, media.file_url, reloadKey]);



  const formatDuration = (seconds) => {
    if (!seconds) return '';
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const formatFileSize = (bytes) => {
    if (!bytes) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const getFileTypeName = () => {
    switch (media.file_type) {
      case 'image': return 'Изображение';
      case 'video': return 'Видео';
      case 'audio': return 'Аудио';
      case 'document': return 'Документ';
      default: return 'Файл';
    }
  };

  const renderFileIcon = () => {
    switch (media.file_type) {
      case 'image': return '🖼️';
      case 'video': return '🎬';
      case 'audio': return '🎵';
      case 'document': return '📄';
      default: return '📎';
    }
  };

  const isVideo = media.file_type === 'video' || media.file_name?.match(/\.(mp4|webm|mov|avi|mkv)$/i);
  const isPdf = media.file_name?.toLowerCase().endsWith('.pdf');
  const isImage = media.file_type === 'image' || media.file_name?.match(/\.(jpg|jpeg|png|gif|webp|svg)$/i);
    // Для видео fallback на file_url/public_url запрещён: это подписанные ссылки Я.Диска
  // с коротким сроком жизни — протухают и дают 403. Видео играет только через стриминг,
  // пока blobUrl не готов — renderVideo показывает «Загрузка видео…»
  const displayUrl = blobUrl || (isVideo ? null : (media.file_url || media.public_url));


  console.log('[MediaViewer] displayUrl:', displayUrl);

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: '40px' }}>
        <div style={{ fontSize: '48px', marginBottom: '10px' }}>⏳</div>
        <p>Загрузка файла...</p>
      </div>
    );
  }

  if (loadError || (!displayUrl && !media.public_url)) {
    return (
      <div style={{ textAlign: 'center', padding: '40px' }}>
        <div style={{ fontSize: '48px', marginBottom: '10px' }}>❌</div>
        <p>Не удалось загрузить файл</p>
        {media.public_url && (
          <a href={media.public_url} target="_blank" rel="noopener noreferrer" style={{ padding: '10px 20px', backgroundColor: '#007bff', color: 'white', textDecoration: 'none', borderRadius: '4px' }}>
            Открыть на Яндекс.Диске
          </a>
        )}
      </div>
    );
  }

  const MAX_VIDEO_RETRIES = 24;       // ~2 минуты ожидания закачки на бэкенде
  const VIDEO_RETRY_DELAY_MS = 5000;

  const handleVideoError = (e) => {
    // MEDIA_ERR_ABORTED (код 1) — загрузку прервали (перезагрузка элемента, StrictMode).
    // Это не ошибка воспроизведения: новый запрос уже уходит, не считаем попыткой
    const errCode = e?.target?.error?.code;
    if (errCode === 1) {
      console.log('[MediaViewer] загрузка видео прервана (MEDIA_ERR_ABORTED) — не считаем ошибкой');
      return;
    }
    const attempt = (videoRetryCountRef.current || 0) + 1;
    if (attempt <= MAX_VIDEO_RETRIES) {
      videoRetryCountRef.current = attempt;
      if (blobUrl && blobUrl.startsWith('blob:')) blobCache.delete(media.id);
      setBlobUrl(null);
      console.warn(`[MediaViewer] видео не готово (код ${errCode}) — попытка ${attempt}/${MAX_VIDEO_RETRIES} через 5 с`);
      setTimeout(() => setReloadKey(k => k + 1), VIDEO_RETRY_DELAY_MS);
      return;
    }
    setVideoError(true);
  };


  const renderVideo = () => {
    if (videoError) {
      return (
        <div style={{ textAlign: 'center', padding: '40px' }}>
          <div style={{ fontSize: '48px' }}>🎬</div>
          <div>Видео не загрузилось</div>
          {media.public_url && (
            <a href={media.public_url} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-block', marginTop: '20px', padding: '10px 20px', backgroundColor: '#007bff', color: 'white', textDecoration: 'none', borderRadius: '4px' }}>
              Открыть на Яндекс.Диске
            </a>
          )}
        </div>
      );
    }

    if (loading || !displayUrl) {
      return (
        <div style={{ textAlign: 'center', padding: '40px' }}>
          <div style={{ fontSize: '48px' }}>⏳</div>
          <div>Загрузка видео…</div>
        </div>
      );
    }

    return (
      <div>
        {/* src напрямую на <video>, без <source>: смена src у <source> не перезапускает
            загрузку — видео могло навсегда остаться на первой (протухшей) ссылке */}
        <video
          key={reloadKey}
          src={displayUrl}
          controls
          style={{ maxWidth: '100%', maxHeight: '70vh' }}
          onError={handleVideoError}
        />
        {/* Под плеером — только описание, без метаданных: они уже есть в нижнем инфо-блоке */}
        {media.description && (
          <div style={{
            marginTop: '10px', padding: '4px 10px', textAlign: 'left',
            fontSize: '13px', color: 'rgba(255,255,255,0.75)', whiteSpace: 'pre-wrap'
          }}>
            {media.description}
          </div>
        )}
      </div>
    );
  };

  const renderAudio = () => {
    if (audioError) {
      return (
        <div style={{ textAlign: 'center', padding: '40px' }}>
          <div style={{ fontSize: '48px' }}>🎵</div>
          <div>Аудио не загрузилось</div>
          {media.public_url && (
            <a href={media.public_url} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-block', marginTop: '20px', padding: '10px 20px', backgroundColor: '#007bff', color: 'white', textDecoration: 'none', borderRadius: '4px' }}>
              Открыть на Яндекс.Диске
            </a>
          )}
        </div>
      );
    }

    return (
      <div>
        <div style={{ padding: '20px', backgroundColor: '#f8f9fa', borderRadius: '8px', marginBottom: '15px', textAlign: 'center' }}>
          <div style={{ fontSize: '48px' }}>🎵</div>
          <div style={{ fontWeight: 'bold' }}>{media.file_name}</div>
        </div>
        <audio controls style={{ width: '100%' }} onError={() => setAudioError(true)}>
          <source src={displayUrl} />
        </audio>
        {media.file_size && (
          <div style={{ marginTop: '10px', padding: '10px', backgroundColor: '#f8f9fa', borderRadius: '6px', textAlign: 'center' }}>
            <strong>Размер:</strong> {formatFileSize(media.file_size)}
          </div>
        )}
      </div>
    );
  };

  const renderDocument = () => {
    if (isPdf) {
      if (loading) {
        return <div style={{ color: 'white', padding: '20px' }}>⏳ Загрузка PDF...</div>;
      }
      
      if (blobUrl) {
        return (
          <div style={{ 
            width: '100%', 
            height: '95%', // 👈 Ограничиваем высоту 80%, чтобы не залезать под блок
            marginBottom: '50px', // 👈 Отступаем снизу, чтобы освободить место под плашку с кнопкой "Закрыть"
            overflow: 'auto',         
            display: 'block',         
            padding: '10px',
            boxSizing: 'border-box'
          }}>
            {/* 👈 Оборачиваем в div, который выровняет по левому краю */}
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', width: 'max-content' }}>
              <Document 
                file={blobUrl} 
                onLoadSuccess={onDocumentLoadSuccess}
                loading={<div style={{ color: 'white' }}>Загрузка документа...</div>}
                error={<div style={{ color: 'red' }}>Ошибка загрузки PDF</div>}
              >
                <Page 
                  pageNumber={pageNumber} 
                  scale={isMobile ? 0.8 : 1.2}
                  renderTextLayer={false} 
                  renderAnnotationLayer={false}
                />
              </Document>
              
              {numPages && numPages > 1 && (
                <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '15px', marginTop: '15px', color: 'white', backgroundColor: 'rgba(0,0,0,0.6)', padding: '8px 15px', borderRadius: '20px', alignSelf: 'center' }}>
                  <button 
                    disabled={pageNumber <= 1} 
                    onClick={() => setPageNumber(p => p - 1)}
                    style={{ background: 'none', border: 'none', color: pageNumber <= 1 ? '#666' : 'white', cursor: pageNumber <= 1 ? 'not-allowed' : 'pointer', fontSize: '18px' }}
                  >
                    ◀
                  </button>
                  <span style={{ fontSize: '14px' }}>Стр. {pageNumber} из {numPages}</span>
                  <button 
                    disabled={pageNumber >= numPages} 
                    onClick={() => setPageNumber(p => p + 1)}
                    style={{ background: 'none', border: 'none', color: pageNumber >= numPages ? '#666' : 'white', cursor: pageNumber >= numPages ? 'not-allowed' : 'pointer', fontSize: '18px' }}
                  >
                    ▶
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      }

      return (
        <div style={{ textAlign: 'center', padding: '40px', color: 'white' }}>
          <div style={{ fontSize: '64px' }}>📄</div>
          <div style={{ fontWeight: 'bold', marginBottom: '10px', color: 'white' }}>{media.file_name}</div>
          <p style={{ color: '#ccc', marginBottom: '20px' }}>Не удалось загрузить PDF для просмотра в браузере.</p>
          <a href={media.public_url || displayUrl} target="_blank" rel="noopener noreferrer" style={{ padding: '10px 20px', backgroundColor: '#007bff', color: 'white', textDecoration: 'none', borderRadius: '4px' }}>
            Открыть файл на Яндекс.Диске
          </a>
        </div>
      );
    }

    // Для остальных документов (doc, docx и т.д.)
    return (
      <div style={{ textAlign: 'center', padding: '40px' }}>
        <div style={{ fontSize: '64px' }}>{renderFileIcon()}</div>
        <div style={{ fontWeight: 'bold', marginBottom: '10px', color: 'white' }}>{media.file_name}</div>
        <a href={media.public_url || displayUrl} target="_blank" rel="noopener noreferrer" style={{ padding: '10px 20px', backgroundColor: '#007bff', color: 'white', textDecoration: 'none', borderRadius: '4px' }}>
          Открыть файл
        </a>
      </div>
    );
  };

  const renderImage = () => {
    if (imageError) {
      return (
        <div style={{ textAlign: 'center', padding: '40px' }}>
          <div style={{ fontSize: '48px' }}>🖼️</div>
          <div>Изображение не загрузилось</div>
          {media.public_url && (
            <a href={media.public_url} target="_blank" rel="noopener noreferrer">Открыть на Яндекс.Диске</a>
          )}
        </div>
      );
    }

    return (
      <div style={{ 
        position: 'relative', 
        width: '100%', 
        height: '100%', 
        overflow: 'hidden',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center'
      }}>
        <div style={{
          position: 'absolute',
          top: '90px',
          right: '20px',
          zIndex: 20,
          display: 'flex',
          gap: '10px',
          backgroundColor: 'rgba(0,0,0,0.5)',
          padding: '8px',
          borderRadius: '8px'
        }}>
          <button onClick={handleZoomIn} style={{ padding: '8px 12px', fontSize: '18px', cursor: 'pointer' }}>➕</button>
          <button onClick={handleZoomOut} style={{ padding: '8px 12px', fontSize: '18px', cursor: 'pointer' }}>➖</button>
          <button onClick={handleReset} style={{ padding: '8px 12px', fontSize: '14px', cursor: 'pointer' }}>⟳</button>
        </div>
        
        <div
          style={{ 
            width: '100%', 
            height: '100%', 
            display: 'flex', 
            alignItems: 'center', 
            justifyContent: 'center',
            cursor: scale > 1 ? 'grab' : 'default',
            overflow: 'hidden'
          }}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        >
          <img
            src={displayUrl}
            alt={media.description || "Изображение"}
            style={{
              transform: `scale(${scale}) translate(${position.x / scale}px, ${position.y / scale}px)`,
              transition: isDragging ? 'none' : 'transform 0.2s',
              maxWidth: '100%',
              maxHeight: '100%',
              objectFit: 'contain'
            }}
            draggable={false}
          />
        </div>
      </div>
    );
  };

  const renderMediaContent = () => {
    if (isVideo) return renderVideo();
    if (media.file_type === 'audio') return renderAudio();
    if (isPdf || media.file_type === 'document') return renderDocument();
    return renderImage();
  };

  return (
    <div style={{ 
      position: 'relative',
      width: '100%',
      height: '100%',
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: 'black'
    }}>
      {/* Кнопка закрытия — рисуется только когда onClose передан (витрина семинаров) */}
      {onClose && (
        <button
          onClick={onClose}
          title="Закрыть (Esc)"
          style={{
            position: 'absolute', top: '10px', right: '20px', zIndex: 30,
            width: '40px', height: '40px', borderRadius: '50%',
            background: 'rgba(0,0,0,0.5)', color: 'white',
            border: '1px solid rgba(255,255,255,0.4)',
            fontSize: '18px', cursor: 'pointer', lineHeight: '1'
          }}
        >
          ✕
        </button>
      )}
      <div style={{ 
        flex: 1,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: '100%',
        height: '100%'
      }}>
        {renderMediaContent()}
      </div>
      
      <div style={{
        position: 'absolute',
        bottom: '1px',
        right: '20px',
        maxWidth: '400px',
        backgroundColor: 'rgba(0, 17, 97, 0.5)', // 👈 Сделали фон темнее (прозрачность 70%)
        color: 'white',
        padding: '1px 15px',
        borderRadius: '8px',
        fontSize: '13px',
        zIndex: 10,
        backdropFilter: 'blur(px)',
        textAlign: 'right',
        transition: 'all 0.5s ease'
      }}>
        
        {/* 👈 Кнопка сворачивания */}
        <button 
          onClick={() => setShowInfo(!showInfo)}
          style={{ 
            background: 'none', border: 'none', color: '#ccc', cursor: 'pointer', 
            fontSize: '12px', padding: '0 0 5px 0', display: 'flex', alignItems: 'center', 
            gap: '5px', marginLeft: 'auto', width: '100%', justifyContent: 'flex-end' 
          }}
        >
          {showInfo ? 'Свернуть ▼' : 'Инфо ▲'}
        </button>

        {showInfo && (
          <div>
            {media.description && (
              <div style={{ marginBottom: '8px', padding: '8px', borderRadius: '6px', fontSize: '14px', textAlign: 'right' }}>            
                {media.description}
              </div>
            )}        
            <div style={{ fontSize: '11px', opacity: 0.9, display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-end' }}>
              <span>{media.file_name}</span>
              <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                <span>
                  {media.file_type === 'image' ? '🖼️ Изображение' : media.file_type === 'video' ? '🎬 Видео' : '📄 Документ'}
                  {media.created_at && ` от ${new Date(media.created_at).toLocaleDateString('ru-RU')}`}
                </span>
                {media.width && media.height && <span>📐 {media.width}×{media.height} px</span>}
                {media.file_size && <span>💾 {(media.file_size / 1024).toFixed(1)} KB</span>}
                {media.duration_seconds && <span>⏱️ {Math.floor(media.duration_seconds / 60)}:{String(media.duration_seconds % 60).padStart(2, '0')}</span>}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// Освобождаем blob-ссылки кеша, когда пользователь покидает страницу
/* window.addEventListener('beforeunload', () => {
  blobCache.forEach(url => URL.revokeObjectURL(url));
  blobCache.clear();
}); */

export default MediaViewer;