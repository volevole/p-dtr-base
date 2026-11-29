// src/AdminSeminarsPage.js
import React, { useState, useEffect } from 'react';
import { FaPlus, FaTrash, FaEdit, FaChevronDown, FaChevronRight, FaVideo, FaImage } from 'react-icons/fa';
import API_URL from './config/api';
import ButtonWithTooltip from './components/ButtonWithTooltip';

export default function AdminSeminarsPage() {
  const [seminars, setSeminars] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  
  // Состояние для раскрытых элементов
  const [expandedSeminars, setExpandedSeminars] = useState({});
  const [expandedSections, setExpandedSections] = useState({});
  
  // Данные для вложенных структур
  const [sectionsData, setSectionsData] = useState({}); // { seminarId: [...] }
  const [cardsData, setCardsData] = useState({}); // { sectionId: [...] }

  // Состояния для форм добавления
  const [newSeminarTitle, setNewSeminarTitle] = useState('');
  const [showAddSeminar, setShowAddSeminar] = useState(false);

    // 👈 Состояния для создания разделов и карточек
  const [addingSectionFor, setAddingSectionFor] = useState(null); // ID семинара, к которому добавляем раздел
  const [newSectionTitle, setNewSectionTitle] = useState('');

  const [addingCardFor, setAddingCardFor] = useState(null); // ID раздела, к которому добавляем карточку
  const [newCardTitle, setNewCardTitle] = useState('');
  const [newCardDesc, setNewCardDesc] = useState('');

  const isMobile = window.innerWidth <= 768;

  useEffect(() => {
    fetchSeminars();
  }, []);

  const fetchSeminars = async () => {
    try {
      setLoading(true);
      const res = await fetch(`${API_URL}/api/video/seminars`, { credentials: 'include' });
      const data = await res.json();
      if (data.success) setSeminars(data.data);
      else setError(data.error);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const fetchSections = async (seminarId) => {
    try {
      const res = await fetch(`${API_URL}/api/video/seminars/${seminarId}/sections`, { credentials: 'include' });
      const data = await res.json();
      if (data.success) setSectionsData(prev => ({ ...prev, [seminarId]: data.data }));
    } catch (err) {
      console.error(err);
    }
  };

  const fetchCards = async (sectionId) => {
    try {
      const res = await fetch(`${API_URL}/api/video/sections/${sectionId}/cards`, { credentials: 'include' });
      const data = await res.json();
      if (data.success) setCardsData(prev => ({ ...prev, [sectionId]: data.data }));
    } catch (err) {
      console.error(err);
    }
  };

  // Переключение раскрытия семинара
  const toggleSeminar = (id) => {
    const isExpanded = !expandedSeminars[id];
    setExpandedSeminars(prev => ({ ...prev, [id]: isExpanded }));
    if (isExpanded && !sectionsData[id]) {
      fetchSections(id);
    }
  };

  // Переключение раскрытия раздела
  const toggleSection = (id) => {
    const isExpanded = !expandedSections[id];
    setExpandedSections(prev => ({ ...prev, [id]: isExpanded }));
    if (isExpanded && !cardsData[id]) {
      fetchCards(id);
    }
  };

  // Создание семинара
  const handleCreateSeminar = async (e) => {
    e.preventDefault();
    if (!newSeminarTitle.trim()) return;
    try {
      const res = await fetch(`${API_URL}/api/video/seminars`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ title: newSeminarTitle })
      });
      const data = await res.json();
      if (data.success) {
        setSeminars([data.data, ...seminars]);
        setNewSeminarTitle('');
        setShowAddSeminar(false);
      }
    } catch (err) {
      alert('Ошибка: ' + err.message);
    }
  };

  // Удаление семинара
  const handleDeleteSeminar = async (seminar) => {
    if (!window.confirm(`Удалить семинар "${seminar.title}" со всеми разделами и карточками?`)) return;
    try {
      await fetch(`${API_URL}/api/video/seminars/${seminar.id}`, { method: 'DELETE', credentials: 'include' });
      setSeminars(seminars.filter(s => s.id !== seminar.id));
    } catch (err) {
      alert('Ошибка удаления: ' + err.message);
    }
  };

  // Создание раздела
  const handleCreateSection = async (seminarId) => {
    if (!newSectionTitle.trim()) return;
    try {
      const res = await fetch(`${API_URL}/api/video/seminars/${seminarId}/sections`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ title: newSectionTitle })
      });
      const data = await res.json();
      if (data.success) {
        // Обновляем локальные данные (добавляем новый раздел в список)
        setSectionsData(prev => ({
          ...prev,
          [seminarId]: [...(prev[seminarId] || []), data.data]
        }));
        setNewSectionTitle('');
        setAddingSectionFor(null); // Закрываем форму
      }
    } catch (err) {
      alert('Ошибка: ' + err.message);
    }
  };

  // Создание карточки
  const handleCreateCard = async (sectionId) => {
    if (!newCardTitle.trim()) return;
    try {
      const res = await fetch(`${API_URL}/api/video/sections/${sectionId}/cards`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ title: newCardTitle, description: newCardDesc })
      });
      const data = await res.json();
      if (data.success) {
        setCardsData(prev => ({
          ...prev,
          [sectionId]: [...(prev[sectionId] || []), data.data]
        }));
        setNewCardTitle('');
        setNewCardDesc('');
        setAddingCardFor(null); // Закрываем форму
      }
    } catch (err) {
      alert('Ошибка: ' + err.message);
    }
  };

    // Редактирование семинара
  const handleEditSeminar = async (seminar) => {
    const newTitle = window.prompt('Изменить название семинара:', seminar.title);
    if (newTitle === null || newTitle.trim() === seminar.title) return;

    try {
      const res = await fetch(`${API_URL}/api/video/seminars/${seminar.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ title: newTitle.trim() })
      });
      const data = await res.json();
      if (data.success) {
        setSeminars(seminars.map(s => s.id === seminar.id ? data.data : s));
      }
    } catch (err) { alert(err.message); }
  };

  // Редактирование раздела
  const handleEditSection = async (section, seminarId) => {
    const newTitle = window.prompt('Изменить название раздела:', section.title);
    if (newTitle === null || newTitle.trim() === section.title) return;

    try {
      const res = await fetch(`${API_URL}/api/video/sections/${section.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ title: newTitle.trim() })
      });
      const data = await res.json();
      if (data.success) {
        setSectionsData(prev => ({
          ...prev,
          [seminarId]: prev[seminarId].map(s => s.id === section.id ? data.data : s)
        }));
      }
    } catch (err) { alert(err.message); }
  };

  // Редактирование карточки
  const handleEditCard = async (card, sectionId) => {
    const newTitle = window.prompt('Изменить заголовок карточки:', card.title);
    if (newTitle === null) return;

    // Для описания тоже можно спросить, но пока только заголовок для простоты
    try {
      const res = await fetch(`${API_URL}/api/video/cards/${card.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ title: newTitle.trim(), description: card.description })
      });
      const data = await res.json();
      if (data.success) {
        setCardsData(prev => ({
          ...prev,
          [sectionId]: prev[sectionId].map(c => c.id === card.id ? data.data : c)
        }));
      }
    } catch (err) { alert(err.message); }
  };

  if (loading) return <div style={{ padding: '20px' }}>Загрузка...</div>;

  return (
    <div className="detail-container" style={{ maxWidth: '1000px', padding: isMobile ? '10px' : '32px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
        <h1 className="detail-title" style={{ margin: 0 }}>Управление семинарами</h1>
        <button 
          onClick={() => setShowAddSeminar(!showAddSeminar)}
          style={{ padding: '8px 16px', backgroundColor: '#007bff', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px' }}
        >
          <FaPlus /> Новый семинар
        </button>
      </div>

      {error && <div style={{ color: 'red', marginBottom: '15px' }}>{error}</div>}

      {/* Форма создания семинара */}
      {showAddSeminar && (
        <form onSubmit={handleCreateSeminar} style={{ marginBottom: '20px', padding: '15px', backgroundColor: '#f8f9fa', borderRadius: '8px', border: '1px solid #dee2e6' }}>
          <input 
            type="text" 
            placeholder="Название семинара" 
            value={newSeminarTitle}
            onChange={e => setNewSeminarTitle(e.target.value)}
            style={{ width: '100%', padding: '10px', marginBottom: '10px', borderRadius: '4px', border: '1px solid #ddd' }}
          />
          <div style={{ display: 'flex', gap: '10px' }}>
            <button type="submit" style={{ padding: '8px 16px', backgroundColor: '#28a745', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer' }}>Сохранить</button>
            <button type="button" onClick={() => setShowAddSeminar(false)} style={{ padding: '8px 16px', backgroundColor: 'transparent', color: '#dc3545', border: '1px solid #dc3545', borderRadius: '4px', cursor: 'pointer' }}>Отмена</button>
          </div>
        </form>
      )}

      {/* Дерево семинаров */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {seminars.map(seminar => (
          <div key={seminar.id} style={{ border: '1px solid #dee2e6', borderRadius: '8px', backgroundColor: 'white', overflow: 'hidden' }}>
            
            {/* Заголовок семинара */}
            <div 
              style={{ padding: '15px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer', backgroundColor: expandedSeminars[seminar.id] ? '#f8f9fa' : 'white' }}
              onClick={() => toggleSeminar(seminar.id)}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontWeight: 'bold', color: '#0d47a1' }}>
                {expandedSeminars[seminar.id] ? <FaChevronDown /> : <FaChevronRight />}
                {seminar.title}
              </div>
              <div style={{ display: 'flex', gap: '10px' }}>
                <button onClick={(e) => { e.stopPropagation(); handleEditSeminar(seminar); }} style={{ background: 'none', border: 'none', color: '#007bff', cursor: 'pointer' }}>
                  <FaEdit />
                </button>
                <button onClick={(e) => { e.stopPropagation(); handleDeleteSeminar(seminar); }} style={{ background: 'none', border: 'none', color: '#dc3545', cursor: 'pointer' }}>
                  <FaTrash />
                </button>
              </div>
            </div>

            {/* Разделы внутри семинара */}
            {expandedSeminars[seminar.id] && (
              <div style={{ padding: '15px', borderTop: '1px solid #eee', backgroundColor: '#fafafa' }}>
                {!sectionsData[seminar.id] ? (
                  <div>Загрузка разделов...</div>
                ) : sectionsData[seminar.id].length === 0 ? (
                  <div style={{ color: '#666' }}>Разделов пока нет.</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {sectionsData[seminar.id].map(section => (
                      <div key={section.id} style={{ border: '1px solid #dee2e6', borderRadius: '6px', backgroundColor: 'white' }}>
                        
                        {/* Заголовок раздела */}
                        <div 
                          style={{ padding: '10px 15px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer', fontWeight: 'bold', color: '#495057' }}
                          onClick={() => toggleSection(section.id)}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            {expandedSections[section.id] ? <FaChevronDown size={12} /> : <FaChevronRight size={12} />}
                            {section.title}
                          </div>
                          <div style={{ display: 'flex', gap: '8px' }}>
                            <button onClick={(e) => { e.stopPropagation(); handleEditSection(section, seminar.id); }} style={{ background: 'none', border: 'none', color: '#007bff', cursor: 'pointer', fontSize: '12px' }}>
                              <FaEdit size={12} />
                            </button>
                            <button onClick={(e) => { e.stopPropagation(); /*handleDeleteSection(section.id, seminar.id); */}} style={{ background: 'none', border: 'none', color: '#dc3545', cursor: 'pointer', fontSize: '12px' }}>
                              Удалить
                            </button>
                          </div>
                        </div>

                        {/* Карточки внутри раздела */}
                        {expandedSections[section.id] && (
                          <div style={{ padding: '10px 15px', borderTop: '1px solid #eee', backgroundColor: '#fff' }}>
                            {!cardsData[section.id] ? (
                              <div>Загрузка карточек...</div>
                            ) : cardsData[section.id].length === 0 ? (
                              <div style={{ color: '#666', fontSize: '13px' }}>Карточек пока нет.</div>
                            ) : (
                                                            cardsData[section.id].map(card => (
                                <div key={card.id} style={{ padding: '8px', borderBottom: '1px dashed #eee', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                    {card.title}
                                    <button onClick={() => handleEditCard(card, section.id)} style={{ background: 'none', border: 'none', color: '#007bff', cursor: 'pointer' }}>
                                      <FaEdit size={12} />
                                    </button>
                                  </div>
                                  <div style={{ fontSize: '12px', color: '#666' }}>
                                    {card.media?.length || 0} медиа
                                  </div>
                                </div>
                              ))
                            )}

                            {/* 👈 Форма добавления карточки */}
                            {addingCardFor === section.id ? (
                              <div style={{ marginTop: '10px', padding: '10px', backgroundColor: '#f8f9fa', borderRadius: '6px', border: '1px solid #dee2e6' }}>
                                <input 
                                  type="text" 
                                  placeholder="Заголовок карточки" 
                                  value={newCardTitle}
                                  onChange={e => setNewCardTitle(e.target.value)}
                                  style={{ width: '100%', padding: '6px', marginBottom: '8px', borderRadius: '4px', border: '1px solid #ddd', boxSizing: 'border-box' }}
                                />
                                <textarea 
                                  placeholder="Описание (необязательно)" 
                                  value={newCardDesc}
                                  onChange={e => setNewCardDesc(e.target.value)}
                                  style={{ width: '100%', padding: '6px', marginBottom: '8px', borderRadius: '4px', border: '1px solid #ddd', boxSizing: 'border-box', height: '60px' }}
                                />
                                <div style={{ display: 'flex', gap: '8px' }}>
                                  <button onClick={() => handleCreateCard(section.id)} style={{ padding: '4px 10px', backgroundColor: '#28a745', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '12px' }}>Сохранить</button>
                                  <button onClick={() => { setAddingCardFor(null); setNewCardTitle(''); setNewCardDesc(''); }} style={{ padding: '4px 10px', backgroundColor: 'transparent', color: '#dc3545', border: '1px solid #dc3545', borderRadius: '4px', cursor: 'pointer', fontSize: '12px' }}>Отмена</button>
                                </div>
                              </div>
                            ) : (
                              <button 
                                onClick={() => setAddingCardFor(section.id)} 
                                style={{ marginTop: '10px', padding: '4px 10px', backgroundColor: '#e3f2fd', color: '#007bff', border: '1px dashed #90caf9', borderRadius: '4px', cursor: 'pointer', fontSize: '12px' }}
                              >
                                + Добавить карточку
                              </button>
                            )}    

                          </div>
                        )}

                      </div>
                    ))}
                  </div>
                )}
                
                                {/* 👈 Форма добавления раздела */}
                {addingSectionFor === seminar.id ? (
                  <div style={{ marginTop: '15px', padding: '10px', backgroundColor: '#f0f9ff', borderRadius: '6px', border: '1px solid #b8daff' }}>
                    <input 
                      type="text" 
                      placeholder="Название раздела" 
                      value={newSectionTitle}
                      onChange={e => setNewSectionTitle(e.target.value)}
                      style={{ width: '100%', padding: '8px', marginBottom: '10px', borderRadius: '4px', border: '1px solid #ddd', boxSizing: 'border-box' }}
                    />
                    <div style={{ display: 'flex', gap: '10px' }}>
                      <button onClick={() => handleCreateSection(seminar.id)} style={{ padding: '6px 12px', backgroundColor: '#28a745', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '13px' }}>Сохранить</button>
                      <button onClick={() => { setAddingSectionFor(null); setNewSectionTitle(''); }} style={{ padding: '6px 12px', backgroundColor: 'transparent', color: '#dc3545', border: '1px solid #dc3545', borderRadius: '4px', cursor: 'pointer', fontSize: '13px' }}>Отмена</button>
                    </div>
                  </div>
                ) : (
                  <button 
                    onClick={() => setAddingSectionFor(seminar.id)} 
                    style={{ marginTop: '15px', padding: '6px 12px', backgroundColor: '#e3f2fd', color: '#007bff', border: '1px dashed #90caf9', borderRadius: '4px', cursor: 'pointer', fontSize: '13px' }}
                  >
                    + Добавить раздел
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}