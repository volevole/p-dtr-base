// src/AdminSeminarsPage.js
import React, { useState, useEffect } from 'react';
import { FaPlus, FaTrash, FaEdit, FaChevronDown, FaChevronRight, FaVideo, FaImage, FaEllipsisV } from 'react-icons/fa';
import API_URL, {isMobile} from './config/api';
import ButtonWithTooltip from './components/ButtonWithTooltip';
import { useNavigate, useLocation } from 'react-router-dom';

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

  // Черновики порядка: { [id]: текст из поля } — сохраняются по кнопке «✓»
  const [sectionOrderDrafts, setSectionOrderDrafts] = useState({});
  const [cardOrderDrafts, setCardOrderDrafts] = useState({});

    // Форма редактирования семинара/раздела (вместо window.prompt)
  const [editing, setEditing] = useState(null); // { type: 'seminar'|'section', id, seminarId, title, description }

    // Подсветка элемента при возврате из редактирования карточки
  const [highlight, setHighlight] = useState(null); // { seminarId, sectionId, cardId }

  // Контекстное меню «⋯» и модалка выбора цели для копирования/перемещения
  const [contextMenu, setContextMenu] = useState(null); // { type, x, y, item, seminarId, sectionId }
  const [targetPicker, setTargetPicker] = useState(null); // { action: 'copy'|'move', type, item, seminarId, sectionId }
  const [pickerSemId, setPickerSemId] = useState(null); // раскрытый семинар в модалке
  const [pickerSections, setPickerSections] = useState(null); // разделы раскрытого семинара в модалке


  const navigate = useNavigate();

    const location = useLocation();

    // Возврат из редактирования карточки: раскрываем дерево ровно до той карточки,
    // которую редактировали, и подсвечиваем путь семинар → раздел → карточка
    useEffect(() => {
        const st = location.state;
        if (st?.openCardId && st?.seminarId && st?.sectionId) {
        setExpandedSeminars(prev => ({ ...prev, [st.seminarId]: true }));
        setExpandedSections(prev => ({ ...prev, [st.sectionId]: true }));
        fetchSections(st.seminarId);
        fetchCards(st.sectionId);
        setHighlight({ seminarId: st.seminarId, sectionId: st.sectionId, cardId: st.openCardId });
        const t = setTimeout(() => setHighlight(null), 5000);
        return () => clearTimeout(t);
        }
    }, []);


  //const isMobile = window.innerWidth <= 768;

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
    setHighlight(null); // пользователь начал своё действие — подсветка больше не нужна
    const isExpanded = !expandedSeminars[id];
    setExpandedSeminars(prev => ({ ...prev, [id]: isExpanded }));
    if (isExpanded && !sectionsData[id]) {
      fetchSections(id);
    }
  };

  // Переключение раскрытия раздела
  const toggleSection = (id) => {
    setHighlight(null);
    const isExpanded = !expandedSections[id];
    setExpandedSections(prev => ({ ...prev, [id]: isExpanded }));
    if (isExpanded && !cardsData[id]) {
      fetchCards(id);
    }
  };


    // Русские формы слова: pluralize(2, 'раздел', 'раздела', 'разделов') → 'раздела'
    const pluralize = (n, one, few, many) => {
    const mod10 = n % 10, mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return one;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
    return many;
    };

    // Общий confirm для удаления: показывает до 2 элементов и сворачивает остальное
    const confirmWithList = (title, items, unitOne, unitFew, unitMany) => {
    let message = title;
    if (items && items.length > 0) {
        const shown = items.slice(0, 2).map(n => typeof n === 'string' ? n : n.title).join('\n');
        message += `\n\n   ${shown}`;
        const rest = items.length - 2;
        if (rest > 0) {
        message += `\nи ещё ${rest} ${pluralize(rest, unitOne, unitFew, unitMany)}`;
        }
    }
    message += '\n\nДействие необратимо.';
    return window.confirm(message);
    };

    // Подтянуть дочерние элементы для confirm (возвращает массив названий или null)
    const fetchChildrenTitles = async (url) => {
    try {
        const res = await fetch(url, { credentials: 'include' });
        const data = await res.json();
        if (data.success && Array.isArray(data.data)) {
        return data.data.map(x => x.title);
        }
    } catch (err) { /* без списка — просто confirm с текстом */ }
    return null;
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
    const sections = await fetchChildrenTitles(`${API_URL}/api/video/seminars/${seminar.id}/sections`);
    const ok = confirmWithList(
        `Удалить семинар "${seminar.title}"${sections?.length ? ` и все его разделы (${sections.length} ${pluralize(sections.length, 'раздел', 'раздела', 'разделов')})?` : '?'}`,
        sections,
        'раздела', 'разделов', 'разделов'
    );
    if (!ok) return;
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

    // Редактирование: открываем форму (title + description с переносами)
  const openEditForm = (type, item, seminarId) => {
    setEditing({ type, id: item.id, seminarId, title: item.title || '', description: item.description || '' });
  };

  // Сохранение формы: тот же PUT, что был в prompt-обработчиках
  const handleSaveEdit = async () => {
    if (!editing.title.trim()) { alert('Название не может быть пустым'); return; }
    try {
      const url = editing.type === 'seminar'
        ? `${API_URL}/api/video/seminars/${editing.id}`
        : `${API_URL}/api/video/sections/${editing.id}`;
      const res = await fetch(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ title: editing.title.trim(), description: editing.description })
      });
      const data = await res.json();
      if (data.success) {
        if (editing.type === 'seminar') {
          setSeminars(seminars.map(s => s.id === editing.id ? data.data : s));
        } else {
          fetchSections(editing.seminarId); // перечитываем — на случай смены порядка
        }
        setEditing(null);
      }
    } catch (err) { alert(err.message); }
  };


  // Переключение флага «В продаже»
  const handleToggleReadyForSale = async (seminar, ready) => {
    try {
      const res = await fetch(`${API_URL}/api/video/seminars/${seminar.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ ready_for_sale: ready })
      });
      const data = await res.json();
      if (data.success) {
        setSeminars(seminars.map(s => s.id === seminar.id ? data.data : s));
      }
    } catch (err) { alert(err.message); }
  };

  // ── Публичные ссылки семинара: выпуск, список, отзыв ──
  const [linksModal, setLinksModal] = useState(null);   // семинар, для которого открыта модалка
  const [links, setLinks] = useState([]);               // выпущенные ссылки этого семинара
  const [linkForm, setLinkForm] = useState({ expires_at: '', label: '' });
  const [linkBusy, setLinkBusy] = useState(false);

  const openLinksModal = async (seminar) => {
    setLinksModal(seminar);
    setLinkForm({ expires_at: '', label: '' });
    try {
      const res = await fetch(`${API_URL}/api/subscriptions/admin/seminar-links?seminar_id=${seminar.id}`, { credentials: 'include' });
      const data = await res.json();
      if (data.success) setLinks(data.data);
    } catch (err) { alert(err.message); }
  };

  const copyText = (text) => {
    navigator.clipboard.writeText(text)
      .then(() => alert('Скопировано в буфер:\n\n' + text))
      .catch(() => window.prompt('Скопируйте вручную:', text));
  };

  const handleCreateLink = async () => {
    if (!linkForm.expires_at) { alert('Укажите дату окончания срока ссылки'); return; }
    setLinkBusy(true);
    try {
      const res = await fetch(`${API_URL}/api/subscriptions/admin/seminar-links`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          seminar_id: linksModal.id,
          expires_at: linkForm.expires_at,   // input type=date даёт 'гггг-мм-дд' — формат принимает $3::date
          label: linkForm.label
        })
      });
      const data = await res.json();
      if (data.success) {
        setLinks([data.data, ...links]);
        copyText(`${linksModal.title}\n\n${data.data.url}`);
        setLinkForm({ expires_at: '', label: '' });
      } else {
        alert(data.error || 'Не удалось выпустить ссылку');
      }
    } catch (err) { alert(err.message); }
    setLinkBusy(false);
  };

  const handleDeleteLink = async (link) => {
    if (!window.confirm(`Отозвать ссылку${link.label ? ` «${link.label}»` : ''}? Перешедшие по ней увидят «Срок действия ссылки истёк».`)) return;
    try {
      const res = await fetch(`${API_URL}/api/subscriptions/admin/seminar-links/${link.id}`, {
        method: 'DELETE',
        credentials: 'include'
      });
      const data = await res.json();
      if (data.success) setLinks(links.filter(l => l.id !== link.id));
    } catch (err) { alert(err.message); }
  };




  // Сохранение порядка раздела (кнопка «✓» рядом с числовым полем)
  const handleSaveSectionOrder = async (section, seminarId) => {
    const raw = sectionOrderDrafts[section.id];
    if (raw === undefined || raw === '') return;
    const order = parseInt(raw, 10);
    if (isNaN(order)) { alert('Порядок — целое число'); return; }
    try {
      const res = await fetch(`${API_URL}/api/video/sections/${section.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ order_index: order })
      });
      const data = await res.json();
      if (data.success) {
        fetchSections(seminarId); // перечитываем — список пересортируется
        setSectionOrderDrafts(prev => { const n = { ...prev }; delete n[section.id]; return n; });
      }
    } catch (err) { alert(err.message); }
  };

  // Сохранение порядка карточки (кнопка «✓» рядом с числовым полем)
  const handleSaveCardOrder = async (card, sectionId) => {
    const raw = cardOrderDrafts[card.id];
    if (raw === undefined || raw === '') return;
    const order = parseInt(raw, 10);
    if (isNaN(order)) { alert('Порядок — целое число'); return; }
    try {
      const res = await fetch(`${API_URL}/api/video/cards/${card.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ order_index: order })
      });
      const data = await res.json();
      if (data.success) {
        fetchCards(sectionId); // перечитываем — список пересортируется
        setCardOrderDrafts(prev => { const n = { ...prev }; delete n[card.id]; return n; });
      }
    } catch (err) { alert(err.message); }
  };


   // Удаление раздела
    const handleDeleteSection = async (section, seminarId) => {
    // Берём уже загруженные карточки (объекты) или подтягиваем
    let cards = cardsData[section.id];
    if (Array.isArray(cards)) {
        // Уже в состоянии — это объекты, берём из них только названия
        cards = cards.map(c => c.title);
    } else {
        cards = await fetchChildrenTitles(`${API_URL}/api/video/cards/section/${section.id}`);
    }
    const titles = Array.isArray(cards) ? cards : null;
    const ok = confirmWithList(
        `Удалить раздел "${section.title}"${titles?.length ? ` и все его карточки (${titles.length} ${pluralize(titles.length, 'карточка', 'карточки', 'карточек')})?` : '?'}`,
        titles,
        'карточки', 'карточек', 'карточек'
    );
    if (!ok) return;
    try {
        const res = await fetch(`${API_URL}/api/video/sections/${section.id}`, { method: 'DELETE', credentials: 'include' });
        const data = await res.json();
        if (data.success) {
        setSectionsData(prev => ({
            ...prev,
            [seminarId]: (prev[seminarId] || []).filter(s => s.id !== section.id)
        }));
        setCardsData(prev => { const copy = { ...prev }; delete copy[section.id]; return copy; });
        setExpandedSections(prev => { const copy = { ...prev }; delete copy[section.id]; return copy; });
        } else {
        alert('Ошибка: ' + (data.error || 'Не удалось удалить раздел'));
        }
    } catch (err) {
        alert('Ошибка удаления: ' + err.message);
    }
    };


  // Редактирование карточки
  const handleEditCard = async (card, sectionId, seminarId) => {
    navigate(`/admin/videoseminarcard/${card.id}`, {
      state: { seminarId, sectionId }
    });


  };

  // Удаление карточки (если ещё не сделано — вот готовая версия)
  const handleDeleteCard = async (card, sectionId) => {
  // Когда появится CRUD медиа — здесь подставим запрос медиафайлов карточки;
  // пока медиа в confirm не выводим
  const ok = confirmWithList(`Удалить карточку "${card.title}"?`, null);
  if (!ok) return;
  try {
      const res = await fetch(`${API_URL}/api/video/cards/${card.id}`, { method: 'DELETE', credentials: 'include' });
      const data = await res.json();
      if (data.success) {
      setCardsData(prev => ({
          ...prev,
          [sectionId]: (prev[sectionId] || []).filter(c => c.id !== card.id)
      }));
      } else {
      alert('Ошибка: ' + (data.error || 'Не удалось удалить карточку'));
      }
  } catch (err) {
      alert('Ошибка удаления: ' + err.message);
  }
  };

    // Открытие контекстного меню «⋯» у карточки/раздела/семинара
  const openContextMenu = (e, type, item, seminarId, sectionId, sourceTitle) => {
    e.stopPropagation();
    setContextMenu({ type, item, seminarId, sectionId, sourceTitle, x: e.clientX, y: e.clientY });
  };

  // Открытие модалки выбора цели
  const openTargetPicker = (action, type, item, seminarId, sectionId, sourceTitle) => {
    setContextMenu(null);
    setPickerSemId(null);
    setPickerSections(null);
    setTargetPicker({ action, type, item, seminarId, sectionId, sourceTitle });
  };

  // Раскрыть семинар в модалке и подтянуть его разделы (для выбора цели карточки)
  const togglePickerSeminar = async (seminarId) => {
    if (pickerSemId === seminarId) { setPickerSemId(null); setPickerSections(null); return; }
    setPickerSemId(seminarId);
    setPickerSections(null);
    try {
      const res = await fetch(`${API_URL}/api/video/seminars/${seminarId}/sections`, { credentials: 'include' });
      const data = await res.json();
      if (data.success) setPickerSections(data.data);
    } catch (err) { alert('Ошибка: ' + err.message); }
  };

  // Копирование/перемещение карточки в выбранный раздел
  const runCardOp = async (action, card, sourceSectionId, targetSectionId) => {
    try {
      const res = await fetch(`${API_URL}/api/video/cards/${card.id}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ target_section_id: targetSectionId })
      });
      const data = await res.json();
      if (!data.success) { alert('Ошибка: ' + (data.error || 'не удалось выполнить')); return; }
      fetchCards(sourceSectionId);
      if (targetSectionId !== sourceSectionId) fetchCards(targetSectionId);
      // Раскрываем целевой путь и подсвечиваем результат
      const targetSemId = data.data.seminar_id;
      if (targetSemId) {
        setExpandedSeminars(p => ({ ...p, [targetSemId]: true }));
        fetchSections(targetSemId);
      }
      setExpandedSections(p => ({ ...p, [targetSectionId]: true }));
      setHighlight({ seminarId: targetSemId, sectionId: targetSectionId, cardId: data.data.card.id });
      setTimeout(() => setHighlight(null), 5000);
      setTargetPicker(null);
    } catch (err) { alert('Ошибка: ' + err.message); }
  };

  // Копирование/перемещение раздела в выбранный семинар
  const runSectionOp = async (action, section, sourceSeminarId, targetSeminarId) => {
    try {
      const res = await fetch(`${API_URL}/api/video/sections/${section.id}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ target_seminar_id: targetSeminarId })
      });
      const data = await res.json();
      if (!data.success) { alert('Ошибка: ' + (data.error || 'не удалось выполнить')); return; }
      fetchSections(sourceSeminarId);
      if (targetSeminarId !== sourceSeminarId) fetchSections(targetSeminarId);
      setExpandedSeminars(p => ({ ...p, [targetSeminarId]: true }));
      setHighlight({ seminarId: targetSeminarId, sectionId: data.data.section.id, cardId: null });
      setTimeout(() => setHighlight(null), 5000);
      setTargetPicker(null);
    } catch (err) { alert('Ошибка: ' + err.message); }
  };

  // Копирование семинара (цель не нужна — копия появляется в общем списке)
  const handleCopySeminar = async (seminar) => {
    try {
      const res = await fetch(`${API_URL}/api/video/seminars/${seminar.id}/copy`, { method: 'POST', credentials: 'include' });
      const data = await res.json();
      if (data.success) {
        setSeminars(prev => [data.data, ...prev]);
        setContextMenu(null);
      } else {
        alert('Ошибка: ' + (data.error || 'не удалось скопировать'));
      }
    } catch (err) { alert('Ошибка: ' + err.message); }
  };

  // Стиль пунктов контекстного меню
  const menuItemStyle = { display: 'block', width: '100%', padding: '8px 14px', background: 'none', border: 'none', textAlign: 'left', 
    cursor: 'pointer', fontSize: '13px', color: '#333' };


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
          <div key={seminar.id} style={{ border: '1px solid #dee2e6', borderRadius: '8px', backgroundColor: 'white', overflow: 'hidden', textAlign: 'left' }}>
            
            {/* Заголовок семинара */}
            <div 
              style={{ padding: isMobile ? '10px 12px' : '15px', display: 'flex', flexDirection: isMobile ? 'column' : 'row', justifyContent: 'space-between', alignItems: isMobile ? 'stretch' : 'center', gap: isMobile ? '10px' : '0', cursor: 'pointer', transition: 'background-color 0.5s', backgroundColor: highlight?.seminarId === seminar.id ? '#fff3cd' : (expandedSeminars[seminar.id] ? '#e3f2fd' : 'white') }}
              onClick={() => toggleSeminar(seminar.id)}
            >
              <div style={{ display: 'flex', flexDirection: isMobile ? 'column' : 'row', alignItems: isMobile ? 'flex-start' : 'center', gap: '10px', flex: '1 1 auto', minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontWeight: 'bold', color: '#0d47a1', minWidth: 0 }}>
                  {expandedSeminars[seminar.id] ? <FaChevronDown /> : <FaChevronRight />}
                  {seminar.title}
                </div>
                {seminar.description && (
                  <div style={{
                    fontSize: '12px', color: '#6c757d', textAlign: 'left',
                    overflow: 'hidden', textOverflow: 'ellipsis',
                    display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 3,
                    minWidth: 0, flex: '1 1 200px'
                  }}>
                    {seminar.description}
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', gap: isMobile ? '6px' : '10px', alignItems: 'center', flexWrap: 'wrap', justifyContent: isMobile ? 'flex-start' : 'flex-end' }}>
                {/* В продаже: только готовые семинары видны пользователям и продаются */}
                <label onClick={(e) => e.stopPropagation()} style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: isMobile ? '11px' : '12px', color: '#495057', cursor: 'pointer', whiteSpace: 'nowrap' }}>
                  <input
                    type="checkbox"
                    checked={!!seminar.ready_for_sale}
                    onChange={(e) => handleToggleReadyForSale(seminar, e.target.checked)}
                  />
                  В продаже
                </label>
                <button
                  onClick={(e) => { e.stopPropagation(); openLinksModal(seminar); }}
                  title="Выпустить публичные ссылки с ограниченным сроком"
                  style={{ background: 'none', border: '1px solid #90caf9', color: '#007bff', borderRadius: '4px', fontSize: '12px', padding: '2px 8px', cursor: 'pointer' }}
                >
                  🔗 Ссылки
                </button>

                <button onClick={(e) => { e.stopPropagation(); openEditForm('seminar', seminar); }} style={{ background: 'none', border: 'none', color: '#007bff', cursor: 'pointer' }}>
                  <FaEdit />
                </button>
                <button onClick={(e) => openContextMenu(e, 'seminar', seminar)} title="Ещё действия" style={{ background: 'none', border: 'none', color: '#495057', cursor: 'pointer' }}>
                  <FaEllipsisV />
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
                          style={{ padding: '10px 15px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer', fontWeight: 'bold', color: '#495057', 
                            transition: 'background-color 0.5s', backgroundColor: highlight?.sectionId === section.id ? '#fff3cd' : (expandedSections[section.id] ? '#e3f2fd' : 'transparent') }}
                          onClick={() => toggleSection(section.id)}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                            {expandedSections[section.id] ? <FaChevronDown size={12} /> : <FaChevronRight size={12} />}
                            <span>{section.title}</span>
                            {section.description && (
                              <span style={{ fontSize: '12px', color: '#6c757d', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {section.description}
                              </span>
                            )}
                          </div>
                          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                            {/* Порядок раздела: число + сохранение по кнопке */}
                            <div onClick={(e) => e.stopPropagation()} style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                              <input
                                type="number"
                                value={sectionOrderDrafts[section.id] ?? section.order_index ?? 0}
                                onChange={e => setSectionOrderDrafts(p => ({ ...p, [section.id]: e.target.value }))}
                                style={{ width: '50px', padding: '2px 4px', border: '1px solid #ddd', borderRadius: '4px', fontSize: '12px' }}
                                title="Порядок раздела"
                              />
                              {sectionOrderDrafts[section.id] !== undefined && sectionOrderDrafts[section.id] !== '' && (
                                <button onClick={() => handleSaveSectionOrder(section, seminar.id)} style={{ padding: '2px 8px', background: '#28a745', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '12px' }}>
                                  ✓
                                </button>
                              )}
                            </div>
                            <button onClick={(e) => { e.stopPropagation(); openEditForm('section', section, seminar.id); }} style={{ background: 'none', border: 'none', color: '#007bff', cursor: 'pointer', fontSize: '12px' }}>
                              <FaEdit size={12} />
                            </button>
                            <button onClick={(e) => openContextMenu(e, 'section', section, seminar.id, null, seminar.title)} title="Ещё действия" 
                                  style={{ background: 'none', border: 'none', color: '#495057', cursor: 'pointer' }}>
                              <FaEllipsisV size={12} />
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
                                <div key={card.id} style={{ padding: '8px', borderBottom: '1px dashed #eee', display: 'flex', justifyContent: 'space-between', alignItems: 'center', transition: 'background-color 0.5s', backgroundColor: highlight?.cardId === card.id ? '#fff3cd' : 'transparent', borderRadius: '4px' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                                    {/* Порядок карточки: число + сохранение по кнопке */}
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                      <input
                                        type="number"
                                        value={cardOrderDrafts[card.id] ?? card.order_index ?? 0}
                                        onChange={e => setCardOrderDrafts(p => ({ ...p, [card.id]: e.target.value }))}
                                        style={{ width: '50px', padding: '2px 4px', border: '1px solid #ddd', borderRadius: '4px', fontSize: '12px' }}
                                        title="Порядок карточки"
                                      />
                                      {cardOrderDrafts[card.id] !== undefined && cardOrderDrafts[card.id] !== '' && (
                                        <button onClick={() => handleSaveCardOrder(card, section.id)} style={{ padding: '2px 8px', background: '#28a745', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '12px' }}>
                                          ✓
                                        </button>
                                      )}
                                    </div>
                                    {card.title}
                                    <button onClick={() => handleEditCard(card, section.id, seminar.id)} style={{ background: 'none', border: 'none', color: '#007bff', cursor: 'pointer' }}>
                                      <FaEdit size={12} />
                                    </button>
                                    <button onClick={(e) => openContextMenu(e, 'card', card, seminar.id, section.id, section.title)} title="Ещё действия" 
                                        style={{ background: 'none', border: 'none', color: '#495057', cursor: 'pointer' }}>
                                      <FaEllipsisV size={12} />
                                    </button>
                                  </div>
                                  <div style={{ fontSize: '12px', color: '#666' }}>
                                    {card.fragment_count || 0} медиа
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

      {/* Контекстное меню «⋯»: скопировать / переместить / удалить */}
      {contextMenu && (
        <>
          <div style={{ position: 'fixed', inset: 0, zIndex: 1090 }} onClick={() => setContextMenu(null)} />
          <div style={{ position: 'fixed', left: contextMenu.x, top: contextMenu.y, zIndex: 1100, backgroundColor: 'white', border: '1px solid #dee2e6', borderRadius: '6px', boxShadow: '0 4px 12px rgba(0,0,0,0.15)', minWidth: '180px', overflow: 'hidden' }}>
            <button style={menuItemStyle} onClick={(e) => {
              e.stopPropagation();
              const cm = contextMenu;
              setContextMenu(null);
              if (cm.type === 'seminar') handleCopySeminar(cm.item);
              else openTargetPicker('copy', cm.type, cm.item, cm.seminarId, cm.sectionId, cm.sourceTitle);
            }}>
              📋 Скопировать
            </button>
            {contextMenu.type !== 'seminar' && (
              <button style={menuItemStyle} onClick={(e) => {
                e.stopPropagation();
                const cm = contextMenu;
                setContextMenu(null);
                openTargetPicker('move', cm.type, cm.item, cm.seminarId, cm.sectionId, cm.sourceTitle);
              }}>
                📦 Переместить
              </button>
            )}
            <button style={{ ...menuItemStyle, color: '#dc3545' }} onClick={(e) => {
              e.stopPropagation();
              const cm = contextMenu;
              setContextMenu(null);
              if (cm.type === 'seminar') handleDeleteSeminar(cm.item);
              else if (cm.type === 'section') handleDeleteSection(cm.item, cm.seminarId);
              else handleDeleteCard(cm.item, cm.sectionId);
            }}>
              🗑 Удалить
            </button>
          </div>
        </>
      )}

      {/* Модалка выбора цели для копирования/перемещения */}
      {targetPicker && (
        <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100 }} onClick={() => setTargetPicker(null)}>
          <div style={{ backgroundColor: 'white', borderRadius: '8px', padding: '20px', width: '90%', maxWidth: '480px', maxHeight: '80vh', overflowY: 'auto' }} onClick={e => e.stopPropagation()}>
            <h3 style={{ margin: '0 0 10px' }}>
              {targetPicker.action === 'copy' ? '📋 Скопировать' : '📦 Переместить'} {targetPicker.type === 'card' ? 'карточку' : 'раздел'} «{targetPicker.item.title}»
            </h3>
            <div style={{ fontSize: '13px', color: '#6c757d', marginBottom: '10px' }}>
              {targetPicker.type === 'card'
                ? 'Выберите раздел, куда поместить карточку (можно тот же — окажется в конце списка).'
                : 'Выберите семинар-цель (можно тот же — раздел окажется в конце).'}
            </div>
            {seminars.map(s => (
              <div key={s.id} style={{ marginBottom: '2px' }}>
                <div
                  style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px', borderRadius: '6px', cursor: 'pointer', backgroundColor: pickerSemId === s.id ? '#e3f2fd' : (s.id === targetPicker.seminarId ? '#fff3cd' : 'transparent') }}
                  onClick={() => {
                    if (targetPicker.type === 'section') {
                      const ok = window.confirm(`${targetPicker.action === 'copy' ? 'Скопировать' : 'Переместить'} раздел «${targetPicker.item.title}» из «${targetPicker.sourceTitle}» в семинар «${s.title}»?`);
                      if (!ok) return;
                      runSectionOp(targetPicker.action, targetPicker.item, targetPicker.seminarId, s.id);
                    } else {
                      togglePickerSeminar(s.id);
                    }
                  }}
                >
                  {targetPicker.type === 'card' && (pickerSemId === s.id ? <FaChevronDown size={12} /> : <FaChevronRight size={12} />)}
                  <span style={{ fontWeight: 'bold', color: '#0d47a1' }}>{s.title}</span>
                  {targetPicker.type === 'section' && <span style={{ fontSize: '12px', color: '#6c757d' }}>— выбрать</span>}
                </div>
                {targetPicker.type === 'card' && pickerSemId === s.id && (
                  <div style={{ paddingLeft: '26px' }}>
                    {!pickerSections ? (
                      <div style={{ fontSize: '13px', color: '#666' }}>Загрузка разделов...</div>
                    ) : pickerSections.length === 0 ? (
                      <div style={{ fontSize: '13px', color: '#666' }}>В семинаре нет разделов.</div>
                    ) : (
                      pickerSections.map(sec => (
                        <div
                          key={sec.id}
                          style={{ padding: '6px 10px', borderRadius: '6px', cursor: 'pointer', backgroundColor: sec.id === targetPicker.sectionId ? '#fff3cd' : 'transparent' }}
                          onClick={() => {
                            const ok = window.confirm(`${targetPicker.action === 'copy' ? 'Скопировать' : 'Переместить'} карточку «${targetPicker.item.title}» из «${targetPicker.sourceTitle}» в раздел «${sec.title}» семинара «${s.title}»?`);
                            if (!ok) return;
                            runCardOp(targetPicker.action, targetPicker.item, targetPicker.sectionId, sec.id);
                          }}
                        >
                          {sec.title}
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            ))}
            <div style={{ marginTop: '10px', textAlign: 'right' }}>
              <button onClick={() => setTargetPicker(null)} style={{ padding: '8px 16px', backgroundColor: 'transparent', color: '#dc3545', border: '1px solid #dc3545', borderRadius: '4px', cursor: 'pointer' }}>Отмена</button>
            </div>
          </div>
        </div>
      )}
  
      {/* Форма редактирования семинара/раздела */}
      {editing && (
        <div
          style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}
          onClick={() => setEditing(null)}
        >
          <div
            style={{ backgroundColor: 'white', borderRadius: '8px', padding: '20px', width: '90%', maxWidth: '480px' }}
            onClick={e => e.stopPropagation()}
          >
            <h3 style={{ margin: '0 0 15px' }}>
              {editing.type === 'seminar' ? 'Редактирование семинара' : 'Редактирование раздела'}
            </h3>
            <label style={{ display: 'block', fontSize: '13px', marginBottom: '4px' }}>Название</label>
            <input
              type="text"
              value={editing.title}
              onChange={e => setEditing(p => ({ ...p, title: e.target.value }))}
              autoFocus
              style={{ width: '100%', padding: '8px', marginBottom: '12px', borderRadius: '4px', border: '1px solid #ddd', boxSizing: 'border-box' }}
            />
            <label style={{ display: 'block', fontSize: '13px', marginBottom: '4px' }}>Описание (показывается на витрине)</label>
            <textarea
              value={editing.description}
              onChange={e => setEditing(p => ({ ...p, description: e.target.value }))}
              rows={4}
              style={{ width: '100%', padding: '8px', marginBottom: '15px', borderRadius: '4px', border: '1px solid #ddd', boxSizing: 'border-box', resize: 'vertical' }}
            />
            <div style={{ display: 'flex', gap: '10px' }}>
              <button onClick={handleSaveEdit} style={{ padding: '8px 16px', backgroundColor: '#28a745', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer' }}>Сохранить</button>
              <button onClick={() => setEditing(null)} style={{ padding: '8px 16px', backgroundColor: 'transparent', color: '#dc3545', border: '1px solid #dc3545', borderRadius: '4px', cursor: 'pointer' }}>Отмена</button>
            </div>
          </div>
        </div>
      )}

      {/* Модалка публичных ссылок семинара */}
      {linksModal && (
        <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 3000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
             onClick={() => setLinksModal(null)}>
          <div style={{ backgroundColor: '#fff', borderRadius: '10px', padding: '20px', width: '560px', maxWidth: '95vw', maxHeight: '85vh', overflowY: 'auto' }}
               onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: '0 0 12px' }}>🔗 Публичные ссылки — «{linksModal.title}»</h3>

            <div style={{ display: 'flex', gap: '8px', marginBottom: '6px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <div>
                <div style={{ fontSize: '12px', color: '#495057', marginBottom: '2px' }}>Действует до</div>
                <input type="date" value={linkForm.expires_at}
                  onChange={(e) => setLinkForm({ ...linkForm, expires_at: e.target.value })}
                  style={{ padding: '6px', border: '1px solid #ced4da', borderRadius: '4px' }} />
              </div>
              <div style={{ flex: 1, minWidth: '150px' }}>
                <div style={{ fontSize: '12px', color: '#495057', marginBottom: '2px' }}>Метка (для кого)</div>
                <input type="text" value={linkForm.label} placeholder="ТГ-канал, рассылка…"
                  onChange={(e) => setLinkForm({ ...linkForm, label: e.target.value })}
                  style={{ width: '100%', padding: '6px', border: '1px solid #ced4da', borderRadius: '4px' }} />
              </div>
              <button onClick={handleCreateLink} disabled={linkBusy}
                style={{ padding: '7px 14px', background: linkBusy ? '#a0c4e8' : '#007bff', color: '#fff', border: 'none', borderRadius: '4px', cursor: linkBusy ? 'default' : 'pointer' }}>
                Выпустить
              </button>
            </div>

            {links.length === 0 ? (
              <div style={{ color: '#6c757d', fontSize: '13px', marginTop: '10px' }}>Ссылок ещё нет. Укажите срок и нажмите «Выпустить».</div>
            ) : (
              <div style={{ marginTop: '12px' }}>
                {links.map(l => {
                  const expired = new Date(l.expires_at) < new Date();
                  return (
                    <div key={l.id} style={{
                      border: '1px solid #e9ecef', borderRadius: '6px', padding: '8px 10px',
                      marginBottom: '8px', display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap'
                    }}>
                      <div style={{ flex: 1, minWidth: '200px' }}>
                        <div style={{ fontSize: '13px' }}>
                          <b>{l.label || 'Без метки'}</b>
                          <span style={{ color: expired ? '#dc3545' : '#198754', marginLeft: '8px', fontSize: '12px' }}>
                            {expired ? 'истекла' : 'активна'} до {new Date(l.expires_at).toLocaleDateString('ru-RU')}
                          </span>
                        </div>
                        <div style={{ fontSize: '11px', color: '#6c757d', wordBreak: 'break-all' }}>{l.url || l.id}</div>
                      </div>
                      <button onClick={() => copyText(l.url || `${window.location.origin}${process.env.PUBLIC_URL || '/larchik'}/seminar/public/l/${l.id}`)}
                        style={{ padding: '4px 10px', background: '#e9ecef', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '12px' }}>
                        Копировать
                      </button>
                      <button onClick={() => handleDeleteLink(l)}
                        style={{ padding: '4px 10px', background: '#f8d7da', color: '#842029', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '12px' }}>
                        Отозвать
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <div style={{ textAlign: 'right', marginTop: '12px' }}>
              <button onClick={() => setLinksModal(null)}
                style={{ padding: '6px 16px', border: '1px solid #ced4da', background: '#fff', borderRadius: '4px', cursor: 'pointer' }}>
                Закрыть
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
