// VideoSeminarCardEditPage.js — редактирование карточки видеосеминара
import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom';
import MediaManager from './MediaManager';
import { FormattedTextarea } from './components/RichText';
import VideoFragmentsPanel from './VideoFragmentsPanel';
import API_URL from './config/api';


function CardEditPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  // контекст «откуда пришли»: id семинара и раздела — чтобы список раскрыл дерево к этой карточке
  const location = useLocation();
  const backState = location.state?.seminarId
    ? { openCardId: id, seminarId: location.state.seminarId, sectionId: location.state.sectionId }
    : undefined;

  const [card, setCard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [formData, setFormData] = useState({
    title: '',
    description: ''
  });

  useEffect(() => {
    if (id) {
      fetchCard();
    }
  }, [id]);

  // mediaVersion — счётчик изменений медиа: MediaManager его увеличивает,
  // VideoFragmentsPanel по нему понимает, что надо перечитать данные
  const [mediaVersion, setMediaVersion] = useState(0);
  const bumpMediaVersion = () => { console.log('[Page] bumpMediaVersion вызван'); setMediaVersion(v => v + 1); };


  const fetchCard = async () => {
    try {
      setLoading(true);
      const response = await fetch(`${API_URL}/api/video/cards/${id}`, {
        credentials: 'include'
      });
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      if (result.data) {
        setCard(result.data);
        setFormData({
          title: result.data.title || '',
          description: result.data.description || ''
        });
      }
    } catch (error) {
      console.error('Error loading card:', error);
      alert('Ошибка загрузки карточки: ' + error.message);
    } finally {
      setLoading(false);
    }
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const response = await fetch(`${API_URL}/api/video/cards/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(formData)
      });
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      alert('Карточка обновлена!');
      fetchCard();
    } catch (error) {
      console.error('Error saving card:', error);
      alert('Ошибка при сохранении: ' + error.message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div style={{ padding: '2rem' }}>Загрузка...</div>;
  if (!card && !loading) return (
    <div style={{ padding: '2rem' }}>
      Карточка не найдена. <Link to="/admin/seminars">← К списку семинаров</Link>
    </div>
  );

  return (
    <div className="edit-page" style={{ maxWidth: '1000px', margin: '0 auto', padding: '20px' }}>
      
      <div style={{ marginBottom: '20px', display: 'flex', gap: '20px' }}>
        <span style={{ display: 'flex', gap: '15px', marginBottom: '10px' }}>
          {/* Свёрнутый список, без состояния раскрытия */}
          <Link to="/admin/seminars" style={{ textDecoration: 'none' }}>← К списку семинаров</Link>
          {/* К карточкам семинара: список раскрыт, нужный семинар и раздел открыты */}
          <Link to="/admin/seminars" state={backState}>К карточкам семинара</Link>
        </span>
      </div>

      <h2>Редактирование карточки: {card?.title}</h2>

      <form onSubmit={handleSubmit} style={{ marginBottom: '40px' }}>
        <div style={{
          backgroundColor: '#f8f9fa',
          padding: '20px',
          borderRadius: '8px',
          marginBottom: '20px'
        }}>
          <div style={{ marginBottom: '15px' }}>
            <label style={{ display: 'block', marginBottom: '5px' }}>
              Заголовок карточки: *
            </label>
            <input
              type="text"
              name="title"
              value={formData.title}
              onChange={handleInputChange}
              style={{ width: '100%', padding: '8px', fontSize: '16px' }}
              required
            />
          </div>

          <div style={{ marginBottom: '15px' }}>
            <label style={{ display: 'block', marginBottom: '5px' }}>
              Описание карточки:
            </label>
            <FormattedTextarea
              name="description"
              value={formData.description}
              onChange={handleInputChange}
              rows={6}
              style={{ width: '100%', padding: '8px', fontSize: '16px' }}
              placeholder="Текст карточки, видимый пользователю"
            />
          </div>
        </div>

        <div style={{
          display: 'flex',
          gap: '15px',
          justifyContent: 'flex-end',
          borderTop: '1px solid #dee2e6',
          paddingTop: '20px'
        }}>
          <button
            type="button"
            onClick={() => navigate('/admin/seminars', { state: backState })}
            style={{
              padding: '10px 20px',
              backgroundColor: '#6c757d',
              color: 'white',
              border: 'none',
              borderRadius: '4px',
              cursor: 'pointer',
              fontSize: '16px'
            }}
          >
            Назад
          </button>

          <button
            type="submit"
            disabled={saving}
            style={{
              padding: '10px 20px',
              backgroundColor: saving ? '#6c757d' : '#28a745',
              color: 'white',
              border: 'none',
              borderRadius: '4px',
              cursor: saving ? 'not-allowed' : 'pointer',
              fontSize: '16px'
            }}
          >
            {saving ? 'Сохранение...' : 'Сохранить изменения'}
          </button>
        </div>
      </form>

      {card && (
        <>
          <div style={{ marginBottom: '20px' }}>
            <h3>Медиафайлы карточки</h3>
            <p style={{ color: '#666', marginBottom: '15px', fontSize: '14px' }}>
              Фото и видео для карточки. Видео можно загрузить на Я.Диск или привязать уже загруженное.
            </p>
            <MediaManager
              entityType="videocard"
              entityId={id}
              entityName={card.title}
              onMediaChanged={bumpMediaVersion}
            />
          </div>


          <VideoFragmentsPanel
            cardId={id}
            refreshKey={mediaVersion}
            cardDescription={formData.description}
            onDescriptionChange={(text) => setFormData(p => ({ ...p, description: text }))}
            cardTitle={card?.title}
            // контекст «где лежит карточка» — из state перехода от списка семинаров;
            // id приходят строками
            cardContext={{
              seminarId: location.state?.seminarId,
              sectionId: location.state?.sectionId
            }}
            // переход к другой карточке — той же навигацией, что handleEditCard:
            // роут + state, чтобы «Назад» и подсветки работали как обычно
            openCard={(targetCardId, sectionId, seminarId) =>
              navigate(`/admin/videoseminarcard/${targetCardId}`, { state: { seminarId, sectionId } })}
            onTitleChange={(t) => setFormData(p => ({ ...p, title: t }))}  
          />        
            <div style={{ textAlign: 'right'}}>
              <Link to="/admin/seminars" state={backState}>НАЗАД</Link>
            </div>
        </>
      )}
    </div>
  );
}

export default CardEditPage;
