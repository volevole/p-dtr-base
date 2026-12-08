// src/AdminUsersPage.js
import React, { useState, useEffect } from 'react';
import { FaUserCheck, FaUserTimes, FaKey, FaTrash, FaUserShield, FaEllipsisV } from 'react-icons/fa';
import API_URL from './config/api';
import { useAuth } from './context/AuthContext';
import { formatPhone } from './utils/formatPhone';
import ButtonWithTooltip from './components/ButtonWithTooltip';
import { SUBSCRIPTION_PLANS } from './utils/appLogic';


const ALL_ROLES = [
  { value: 'admin', label: 'Администратор' },
  { value: 'admin_content', label: 'Контент-менеджер' },
  { value: 'pdtr_content', label: 'P-DTR Контент' },
  { value: 'appointments', label: 'Мастер (Приёмы)' },
  { value: 'supplement_pdtr_advance', label: 'ПДТР - Advance' },
  { value: 'supplement_pdtr_intermedia', label: 'ПДТР - Intermedia' },
  { value: 'supplement_pdtr_integrative', label: 'ПДТР - Integrative' },
  { value: 'supplement_pdtr_sourcecode', label: 'ПДТР - Sourcecode' }
];

export default function AdminUsersPage() {
  const { user: currentUser } = useAuth();
  const [activeTab, setActiveTab] = useState('all');
  const [users, setUsers] = useState([]);
  const [pendingUsers, setPendingUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  
  // Состояние для модалки управления
  const [selectedUser, setSelectedUser] = useState(null);
  const [userRoles, setUserRoles] = useState([]);
  const [approveMode, setApproveMode] = useState(false);
  const [openMenuId, setOpenMenuId] = useState(null);

  // -- отчёт об активности пользователя
  const [activityUserId, setActivityUserId] = useState(null);
  const [activityData, setActivityData] = useState(null);
  const [activityLoading, setActivityLoading] = useState(false);

  // -- подписки: заявки и выданные
  const [subRequests, setSubRequests] = useState([]);
  const [subsList, setSubsList] = useState([]);

  const isMobile = window.innerWidth <= 768;
  const planName = (code) => (SUBSCRIPTION_PLANS[code] ? SUBSCRIPTION_PLANS[code].name : code);
  // Человекочитаемый срок плана: «на 8 дней», «на год», «бессрочно»
  const planTerm = (code) => {
    const p = SUBSCRIPTION_PLANS[code];
    if (!p) return '';
    if (p.durationDays == null) return 'бессрочно';
    if (p.durationDays === 365) return 'на год';
    return `на ${p.durationDays} дней`;
  };


  // Счётчики заявок грузим всегда, независимо от активной вкладки — иначе бейджи врут
  const fetchCounters = async () => {
    try {
      const [u, r] = await Promise.all([
        fetch(`${API_URL}/api/admin/users/pending`, { credentials: 'include' }),
        fetch(`${API_URL}/api/subscriptions/admin/subscription-requests`, { credentials: 'include' })
      ]);
      const ud = await u.json();
      const rd = await r.json();
      if (ud.success) setPendingUsers(ud.users);
      if (rd.success) setSubRequests(rd.data);
    } catch (err) { /* счётчики не критичны */ }
  };

  useEffect(() => {
    fetchData();
    fetchCounters();
  }, [activeTab]);


  const fetchData = async () => {
    try {
      setLoading(true);
      setError('');
      if (activeTab === 'subs') {
        const [rRes, sRes] = await Promise.all([
          fetch(`${API_URL}/api/subscriptions/admin/subscription-requests`, { credentials: 'include' }),
          fetch(`${API_URL}/api/subscriptions/admin/subscriptions`, { credentials: 'include' })
        ]);
        const rd = await rRes.json();
        const sd = await sRes.json();
        if (rd.success) setSubRequests(rd.data); else setError(rd.error || 'Ошибка загрузки заявок');
        if (sd.success) setSubsList(sd.data); else setError(sd.error || 'Ошибка загрузки подписок');
      } else {
        const endpoint = activeTab === 'all' ? '' : '/pending';
        const res = await fetch(`${API_URL}/api/admin/users${endpoint}`, { credentials: 'include' });
        const data = await res.json();
        if (data.success) {
          if (activeTab === 'all') setUsers(data.users);
          else setPendingUsers(data.users);
        } else {
          setError(data.error || 'Ошибка загрузки');
        }
      }
    } catch (err) {
      setError('Ошибка сети: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  // Одобрение регистрации: открываем ту же модалку ролей в режиме approve
  const handleApprove = (user) => {
    setSelectedUser(user);
    setUserRoles(['appointments']); // стартовая роль нового юзера
    setApproveMode(true);
  };

  const handleReject = async (id) => {
    if (!window.confirm('Отклонить заявку? Пользователь будет удален.')) return;
    try {
      await fetch(`${API_URL}/api/admin/users/${id}/reject`, { method: 'POST', credentials: 'include' });
      fetchData();
      fetchCounters();
    } catch (err) { alert(err.message); }
  };

  const handleGrantSubRequest = async (r) => {
    const note = prompt('Примечание к выдаче (необязательно):', '');
    if (note === null) return;
    try {
      const res = await fetch(`${API_URL}/api/subscriptions/admin/subscription-requests/${r.id}/grant`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ note: note || null })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        alert('Подписка выдана!');
      } else {
        alert('Ошибка: ' + (data.error || `код ${res.status}`));
      }
      fetchData();
      fetchCounters();
    } catch (err) { alert(err.message); }
  };

  const handleRejectSubRequest = async (r) => {
    const reason = prompt('Причина отклонения (сохранится в примечании заявки):', '');
    if (reason === null) return;
    if (!window.confirm('Отклонить заявку на подписку?')) return;
    try {
      const res = await fetch(`${API_URL}/api/subscriptions/admin/subscription-requests/${r.id}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ note: reason || null })
      });
      const data = await res.json();
      if (!(res.ok && data.success)) alert('Ошибка: ' + (data.error || `код ${res.status}`));
      fetchData();
      fetchCounters();
    } catch (err) { alert(err.message); }
  };

  const handleEditSubRequestNote = async (r) => {
    const note = prompt('Примечание к заявке:', r.note || '');
    if (note === null) return;
    try {
      const res = await fetch(`${API_URL}/api/subscriptions/admin/subscription-requests/${r.id}/note`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ note: note || null })
      });
      const data = await res.json();
      if (!(res.ok && data.success)) alert('Ошибка: ' + (data.error || `код ${res.status}`));
      fetchData();
    } catch (err) { alert(err.message); }
  };

  const handleEditSubscription = async (s) => {
    const cur = s.expires_at ? new Date(s.expires_at).toLocaleDateString('sv-SE') : '';
    const exp = prompt(`Дата окончания (ГГГГ-ММ-ДД). Пусто — бессрочно.\nТекущая: ${cur || 'бессрочно'}`, cur);
    if (exp === null) return;
    const note = prompt('Примечание:', s.note || '');
    if (note === null) return;
    try {
      const res = await fetch(`${API_URL}/api/subscriptions/admin/subscriptions/${s.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ expires_at: exp || null, note: note || null })
      });
      const data = await res.json();
      if (!(res.ok && data.success)) alert('Ошибка: ' + (data.error || `код ${res.status}`));
      fetchData();
    } catch (err) { alert(err.message); }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Удалить пользователя безвозвратно?')) return;
    try {
      await fetch(`${API_URL}/api/admin/users/${id}`, { method: 'DELETE', credentials: 'include' });
      fetchData();
    } catch (err) { alert(err.message); }
  };

  const handleResetPassword = async (id) => {
    const newPassword = prompt('Введите новый пароль (минимум 8 символов):');
    if (!newPassword) return;
    try {
      const res = await fetch(`${API_URL}/api/admin/users/${id}/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ newPassword })
      });
      const data = await res.json();
      if (data.success) alert('Пароль сброшен!');
      else alert('Ошибка: ' + data.error);
    } catch (err) { alert(err.message); }
  };

  const handleOpenRolesModal = (user) => {
    setSelectedUser(user);
    setUserRoles(user.roles || []);
  };

  const handleSaveRoles = async () => {
    try {
      const res = await fetch(`${API_URL}/api/admin/users/${selectedUser.id}/roles`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ roles: userRoles })
      });
      if (res.ok) {
        setSelectedUser(null);
        fetchData();
      } else {
        alert('Ошибка при сохранении ролей');
      }
    } catch (err) { alert(err.message); }
  };

  const handleConfirmApprove = async () => {
    if (!selectedUser) return;
    try {
      const res = await fetch(`${API_URL}/api/admin/users/${selectedUser.id}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ roles: userRoles })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setSelectedUser(null);
        setApproveMode(false);
        fetchData();
        fetchCounters();
      } else {
        alert('Ошибка при подтверждении: ' + (data.error || `код ${res.status}`));
      }
    } catch (err) { alert(err.message); }
  };


    const handleOpenActivity = async (id) => {
    setActivityUserId(id);
    setActivityLoading(true);
    setActivityData(null);
    try {
      const [res, subsRes, reqRes] = await Promise.all([
        fetch(`${API_URL}/api/admin/users/${id}/activity`, { credentials: 'include' }),
        fetch(`${API_URL}/api/subscriptions/admin/subscriptions?user_id=${id}`, { credentials: 'include' }),
        fetch(`${API_URL}/api/subscriptions/admin/subscription-requests?user_id=${id}`, { credentials: 'include' })
      ]);
      const data = await res.json();
      const subsData = await subsRes.json();
      const reqData = await reqRes.json();
      if (data.success) {
        setActivityData({
          ...data.data,
          subs: subsData.success ? subsData.data : [],
          subReqs: reqData.success ? reqData.data : []
        });
      } else {
        alert('Ошибка загрузки отчета');
      }
    } catch (err) {
      alert('Ошибка сети: ' + err.message);
    } finally {
      setActivityLoading(false);
    }
  };

  const toggleRole = (roleValue) => {
    setUserRoles(prev => 
      prev.includes(roleValue) ? prev.filter(r => r !== roleValue) : [...prev, roleValue]
    );
  };

  if (currentUser && !currentUser.roles?.includes('admin')) {
    return <div style={{ padding: '40px', textAlign: 'center', color: 'red' }}>Доступ запрещен. Только для администраторов.</div>;
  }

  return (
    <div className="detail-container" style={{ maxWidth: '1000px', padding: isMobile ? '10px' : '32px' }}>
      <h1 className="detail-title" style={{ marginBottom: '20px' }}>Управление пользователями</h1>

      {/* Вкладки */}
      <div style={{ display: 'flex', borderBottom: '1px solid #dee2e6', marginBottom: '20px', gap: '5px' }}>
        <button 
          onClick={() => setActiveTab('all')} 
          style={{ padding: '10px 20px', backgroundColor: activeTab === 'all' ? '#007bff' : '#f8f9fa', color: activeTab === 'all' ? 'white' : '#495057', border: 'none', borderRadius: '8px 8px 0 0', cursor: 'pointer', fontWeight: activeTab === 'all' ? 'bold' : 'normal' }}
        >
          Все пользователи
        </button>
        <button 
          onClick={() => setActiveTab('pending')} 
          style={{ padding: '10px 20px', backgroundColor: activeTab === 'pending' ? '#007bff' : '#f8f9fa', color: activeTab === 'pending' ? 'white' : '#495057', border: 'none', borderRadius: '8px 8px 0 0', cursor: 'pointer', fontWeight: activeTab === 'pending' ? 'bold' : 'normal' }}
        >
          Заявки ({pendingUsers.length})
        </button>
        <button 
          onClick={() => setActiveTab('subs')} 
          style={{ padding: '10px 20px', backgroundColor: activeTab === 'subs' ? '#007bff' : '#f8f9fa', color: activeTab === 'subs' ? 'white' : '#495057', border: 'none', borderRadius: '8px 8px 0 0', cursor: 'pointer', fontWeight: activeTab === 'subs' ? 'bold' : 'normal' }}
        >
          Подписки ({subRequests.filter(r => r.status === 'pending').length})
        </button>
      </div>

      {error && <div style={{ color: 'red', marginBottom: '15px' }}>{error}</div>}

      {loading ? (
        <div>Загрузка...</div>
      ) : activeTab === 'all' ? (
        /* СПИСОК ВСЕХ ПОЛЬЗОВАТЕЛЕЙ */
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {users.map(u => (
          <div key={u.id} style={{ border: '1px solid #dee2e6', borderRadius: '8px', padding: isMobile ? '10px' : '15px', backgroundColor: 'white', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            
            {/* ВЕРХНЯЯ СТРОКА: Аватар и Информация */}
            <div style={{ display: 'flex', gap: '15px', alignItems: 'center' }}>
              
              {/* 👈 Блок с аватаром */}
              <div style={{ 
                width: '48px', 
                height: '48px', 
                borderRadius: '50%', 
                backgroundColor: '#e9ecef', 
                overflow: 'hidden',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}>
                {u.avatar_url ? (
                  <img 
                    src={`${API_URL}/api/curl-proxy-image?url=${encodeURIComponent(u.avatar_url)}&size=S`} 
                    alt="Аватар" 
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }} 
                  />
                ) : (
                  <span style={{ fontWeight: 'bold', color: '#6c757d', fontSize: '18px' }}>
                    {u.name?.charAt(0).toUpperCase() || '?'}
                  </span>
                )}
              </div>

              {/* Блок с именем и контактами */}
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 'bold', fontSize: '16px' }}>
                  {u.name || 'Без имени'} {u.is_active ? '🟢' : '🔴'}
                </div>
                <div style={{ color: '#666', fontSize: '14px' }}>
                  {formatPhone(u.phone)} {u.email && `| ${u.email}`}
                </div>
                <div style={{ marginTop: '5px', display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                  {u.roles.map(r => (
                    <span key={r} style={{ backgroundColor: '#e3f2fd', color: '#0056b3', padding: '2px 8px', borderRadius: '12px', fontSize: '11px', fontWeight: 'bold' }}>{r}</span>
                  ))}
                </div>
              </div>
            </div>

            {/* НИЖНЯЯ СТРОКА: Статистика (слева) и Кнопки (справа) */}
            <div style={{ 
              display: 'flex', 
              justifyContent: 'space-between', 
              alignItems: 'center', 
              width: '100%',
              flexWrap: 'nowrap' // 👈 Жестко держим в одну строку
            }}>
              
              {/* БЛОК: Статистика */}
              <div style={{ 
                display: 'flex', 
                gap: isMobile ? '8px' : '15px', 
                backgroundColor: '#f8f9fa', 
                padding: isMobile ? '4px 8px' : '5px 12px', 
                borderRadius: '20px', 
                border: '1px solid #e9ecef',
                flexShrink: 0 
              }}>
                <div title="Клиентов" style={{ display: 'flex', alignItems: 'center', gap: '2px', fontSize: isMobile ? '12px' : '13px', color: '#495057' }}>
                  👥 <strong>{u.clients_count || 0}</strong>
                </div>
                <div title="Приёмов" style={{ display: 'flex', alignItems: 'center', gap: '2px', fontSize: isMobile ? '12px' : '13px', color: '#495057' }}>
                  📅 <strong>{u.appointments_count || 0}</strong>
                </div>
              </div>

              {/* БЛОК: Кнопки */}
              <div style={{ display: 'flex', gap: '8px', flexShrink: 0 }}>
                <ButtonWithTooltip 
                  onClick={() => handleOpenRolesModal(u)} 
                  tooltip="Управление ролями" 
                  style={{ padding: '8px', backgroundColor: '#e3f2fd', color: '#007bff', border: '1px solid #90caf9', borderRadius: '4px', cursor: 'pointer' }}
                >
                  <FaUserShield />
                </ButtonWithTooltip>

                <ButtonWithTooltip 
                  onClick={() => handleResetPassword(u.id)} 
                  tooltip="Сбросить пароль" 
                  style={{ padding: '8px', backgroundColor: '#fff3cd', color: '#856404', border: '1px solid #ffeeba', borderRadius: '4px', cursor: 'pointer' }}
                >
                  <FaKey />
                </ButtonWithTooltip>

                {/* Кнопка Три точки и контекстное меню */}
                <div style={{ position: 'relative' }}>
                  <ButtonWithTooltip 
                    onClick={() => setOpenMenuId(openMenuId === u.id ? null : u.id)} 
                    tooltip="Дополнительные действия" 
                    style={{ padding: '8px', backgroundColor: '#f8f9fa', color: '#495057', border: '1px solid #dee2e6', borderRadius: '4px', cursor: 'pointer' }}
                  >
                    <FaEllipsisV />
                  </ButtonWithTooltip>

                  {/* Выпадающее меню */}
                  {openMenuId === u.id && (
                    <>
                      <div onClick={() => setOpenMenuId(null)} style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 999 }} />
                      <div style={{ position: 'absolute', top: '100%', right: 0, marginTop: '5px', backgroundColor: 'white', border: '1px solid #dee2e6', borderRadius: '8px', boxShadow: '0 4px 12px rgba(0,0,0,0.15)', zIndex: 1000, minWidth: '180px', overflow: 'hidden' }}>
                      
                        <button 
                          onClick={() => { handleOpenActivity(u.id); setOpenMenuId(null); }} 
                          style={{ padding: '10px 15px', border: 'none', background: 'transparent', width: '100%', textAlign: 'left', cursor: 'pointer', color: '#007bff', fontSize: '14px', display: 'flex', alignItems: 'center', gap: '8px', borderBottom: '1px solid #eee' }}
                        >
                          📊 Отчёт об активности
                        </button>

                        <button onClick={() => { handleDelete(u.id); setOpenMenuId(null); }} style={{ padding: '10px 15px', border: 'none', background: 'transparent', width: '100%', textAlign: 'left', cursor: 'pointer', color: '#dc3545', fontSize: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <FaTrash /> Удалить пользователя
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
      ) : activeTab === 'subs' ? (
        /* ПОДПИСКИ */
        <div style={{ display: 'flex', flexDirection: 'column', gap: '25px' }}>
          <div>
            <h3 style={{ margin: '0 0 10px 0' }}>📨 Заявки на подписки</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {subRequests.length === 0 ? (
                <div>Заявок нет.</div>
              ) : subRequests.map(r => (
                <div key={r.id} style={{ position: 'relative', border: '1px solid #dee2e6', borderRadius: '8px', padding: '15px 15px 30px 15px', 
                      backgroundColor: r.status === 'pending' ? '#fff8e1' : '#f8f9fa', display: 'flex', 
                      justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                  <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
                    <div style={{ width: '40px', height: '40px', borderRadius: '50%', backgroundColor: '#e9ecef', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      {r.user_avatar_url ? (
                        <img
                          src={`${API_URL}/api/curl-proxy-image?url=${encodeURIComponent(r.user_avatar_url)}&size=S`}
                          alt="Аватар"
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        />
                      ) : (
                        <span style={{ fontWeight: 'bold', color: '#6c757d', fontSize: '16px' }}>
                          {r.user_name?.charAt(0).toUpperCase() || '?'}
                        </span>
                      )}
                    </div>
                    <div>
                      <div style={{ fontWeight: 'bold', fontSize: '15px' }}>
                        {r.user_name || 'Без имени'} — {planName(r.plan_code)}{r.seminar_title ? `: ${r.seminar_title}` : ''}
                      </div>

                    <div style={{ color: '#666', fontSize: '13px' }}>
                      {formatPhone(r.user_phone)} {r.user_email && `| ${r.user_email}`} | {new Date(r.created_at).toLocaleString('ru-RU')}
                    </div>
                    <div style={{ marginTop: '4px', fontSize: '12px', fontWeight: 'bold', color: r.status === 'pending' ? '#856404' : r.status === 'granted' ? '#28a745' : '#dc3545' }}>
                      {r.status === 'pending' ? '⏳ Ожидает обработки' : r.status === 'granted' ? '✅ Выдана' : '❌ Отклонена'}
                      {r.note && <span style={{ fontWeight: 'normal', color: '#856404' }}> | 📝 {r.note}</span>}
                    </div>
                    <button onClick={() => handleEditSubRequestNote(r)} style={{ marginTop: '4px', padding: '2px 8px', fontSize: '12px', background: 'none', border: '1px solid #dee2e6', borderRadius: '4px', cursor: 'pointer', color: '#495057' }}>
                      ✎ Примечание
                    </button>
                    </div>
                  </div>
                  {r.status === 'pending' && (
                    <div style={{ display: 'flex', gap: '10px' }}>
                      <button onClick={() => handleGrantSubRequest(r)} style={{ padding: '8px 12px', backgroundColor: '#28a745', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer' }}>
                        Выдать
                      </button>
                      <button onClick={() => handleRejectSubRequest(r)} style={{ padding: '8px 12px', backgroundColor: '#dc3545', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer' }}>
                        Отклонить
                      </button>
                    </div>
                  )}
                  <div style={{ position: 'absolute', right: '15px', bottom: '8px', fontSize: '14px', fontWeight: 'bold', color: '#495057' }}>
                    {planTerm(r.plan_code)}
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div>
            <h3 style={{ margin: '0 0 10px 0' }}>📋 Все выданные подписки</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {subsList.length === 0 ? (
                <div>Подписок нет.</div>
              ) : subsList.map(s => (
                <div key={s.id} style={{ border: '1px solid #dee2e6', borderRadius: '8px', padding: '10px 15px', backgroundColor: s.is_active ? 'white' : '#f8f9fa', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                  <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
                    <div style={{ width: '40px', height: '40px', borderRadius: '50%', backgroundColor: '#e9ecef', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      {s.user_avatar_url ? (
                        <img
                          src={`${API_URL}/api/curl-proxy-image?url=${encodeURIComponent(s.user_avatar_url)}&size=S`}
                          alt="Аватар"
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        />
                      ) : (
                        <span style={{ fontWeight: 'bold', color: '#6c757d', fontSize: '16px' }}>
                          {s.user_name?.charAt(0).toUpperCase() || '?'}
                        </span>
                      )}
                    </div>
                    <div>
                      <div style={{ fontWeight: 'bold', fontSize: '14px' }}>
                      {s.user_name || 'Без имени'} — {planName(s.plan_code)}{s.seminar_title ? `: ${s.seminar_title}` : ''} {s.is_active ? '🟢' : '⚪'}
                    </div>
                    <div style={{ color: '#666', fontSize: '13px' }}>
                      Выдана: {new Date(s.created_at).toLocaleDateString('ru-RU')}
                      {s.expires_at ? ` | до ${new Date(s.expires_at).toLocaleDateString('ru-RU')}` : ' | бессрочно'}
                    </div>
                    {s.note && <div style={{ color: '#856404', fontSize: '13px' }}>📝 {s.note}</div>}
                    </div>
                  </div>
                  <button onClick={() => handleEditSubscription(s)} title="Править срок и примечание" style={{ padding: '6px 12px', backgroundColor: '#e3f2fd', color: '#007bff', border: '1px solid #90caf9', borderRadius: '4px', cursor: 'pointer' }}>
                    ✎
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        /* СПИСОК ЗАЯВОК */
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {pendingUsers.length === 0 ? <div>Нет новых заявок.</div> : pendingUsers.map(u => (
            <div key={u.id} style={{ border: '1px solid #dee2e6', borderRadius: '8px', padding: '15px', backgroundColor: '#f8f9fa', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontWeight: 'bold', fontSize: '16px' }}>{u.name}</div>
                <div style={{ color: '#666', fontSize: '14px' }}>{formatPhone(u.phone)} {u.email && `| ${u.email}`}</div>
              </div>
              <div style={{ display: 'flex', gap: '10px' }}>
                <ButtonWithTooltip 
                  onClick={() => handleApprove(u)} 
                  tooltip="Подтвердить регистрацию и назначить роли"
                  style={{ padding: '8px 12px', backgroundColor: '#28a745', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '5px' }}
                >
                  <FaUserCheck /> Подтвердить
                </ButtonWithTooltip>

                <ButtonWithTooltip 
                  onClick={() => handleReject(u.id)} 
                  tooltip="Отклонить заявку (пользователь будет удален)"
                  style={{ padding: '8px 12px', backgroundColor: '#dc3545', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '5px' }}
                >
                  <FaUserTimes /> Отклонить
                </ButtonWithTooltip>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* МОДАЛКА УПРАВЛЕНИЯ РОЛЯМИ */}
      {selectedUser && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ backgroundColor: 'white', padding: '20px', borderRadius: '8px', width: '400px',  maxWidth: '90%' }}>
            <h3 style={{ marginTop: 0 }}>{approveMode ? 'Одобрение регистрации' : 'Роли Ларчика'}: {selectedUser.name}</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '20px' }}>
              {ALL_ROLES.map(r => (
                <label key={r.value} style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                  <input type="checkbox" checked={userRoles.includes(r.value)} onChange={() => toggleRole(r.value)} style={{ width: '16px', height: '16px' }} />
                  {r.label}
                </label>
              ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <ButtonWithTooltip 
                onClick={() => { setSelectedUser(null); setApproveMode(false); }} 
                tooltip="Закрыть без сохранения"
                style={{ padding: '8px 16px', border: '1px solid #ddd', borderRadius: '4px', cursor: 'pointer', background: 'white' }}
              >
                Отмена
              </ButtonWithTooltip>

              <ButtonWithTooltip 
                onClick={approveMode ? handleConfirmApprove : handleSaveRoles} 
                tooltip={approveMode ? 'Одобрить регистрацию с выбранными ролями' : 'Сохранить изменения ролей'}
                style={{ padding: '8px 16px', backgroundColor: '#007bff', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer' }}
              >
                Сохранить
              </ButtonWithTooltip>
            </div>
          </div>
        </div>
      )}
      {/* МОДАЛКА ОТЧЕТА ОБ АКТИВНОСТИ */}
      {activityUserId && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: isMobile ? 'flex-start' : 'center', justifyContent: 'center', zIndex: 1000, padding: isMobile ? '0' : '20px' }}>
          <div style={{ 
            backgroundColor: 'white', 
            padding: isMobile ? '15px' : '20px', 
            borderRadius: isMobile ? '0' : '8px', 
            width: isMobile ? '100vw' : '100%', 
            maxWidth: isMobile ? '100vw' : '800px', 
            height: isMobile ? '100dvh' : 'auto', // 👈 Используем 100dvh вместо 100vh
            maxHeight: isMobile ? '100dvh' : '90vh', 
            display: 'flex', 
            flexDirection: 'column', 
            boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
            paddingTop: isMobile ? 'calc(15px + env(safe-area-inset-top))' : '20px', // 👈 Отступ под системную шапку
            paddingBottom: isMobile ? 'calc(15px + env(safe-area-inset-bottom))' : '20px' // 👈 Отступ под системные кнопки
          }}>
            
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #eee', paddingBottom: '15px', marginBottom: '15px' }}>
              {/* 👈 Центрируем заголовок, оставляя место для крестика */}
              <h3 style={{ margin: 0, color: '#0d47a1', flex: 1, textAlign: 'center', fontSize: isMobile ? '18px' : '20px' }}>Отчёт об активности</h3>
              <button onClick={() => setActivityUserId(null)} style={{ background: 'none', border: 'none', fontSize: '24px', cursor: 'pointer', color: '#666', lineHeight: 1, padding: '0 5px' }}>✕</button>
            </div>
            
            <div style={{ overflowY: 'auto', flex: 1, paddingRight: '10px', paddingBottom: isMobile ? '30px' : '0' }}>
              {activityLoading ? (
                <div style={{ textAlign: 'center', padding: '40px', color: '#666' }}>⏳ Сбор данных...</div>
              ) : activityData ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                  
                  {/* Блок 1: Пользователь */}
                  <div style={{ backgroundColor: '#f8f9fa', padding: '15px', borderRadius: '8px', border: '1px solid #dee2e6', display: 'flex', gap: '15px', alignItems: 'center' }}>
                    {/* 👈 Аватар */}
                    <div style={{ width: '64px', height: '64px', borderRadius: '50%', backgroundColor: '#e9ecef', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      {activityData.user.avatar_url ? (
                        <img 
                          src={`${API_URL}/api/curl-proxy-image?url=${encodeURIComponent(activityData.user.avatar_url)}&size=S`} 
                          alt="Аватар" 
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }} 
                        />
                      ) : (
                        <span style={{ fontWeight: 'bold', color: '#6c757d', fontSize: '24px' }}>
                          {activityData.user.name?.charAt(0).toUpperCase() || '?'}
                        </span>
                      )}
                    </div>

                    <div>
                      <h4 style={{ margin: '0 0 10px 0', color: '#0056b3' }}>{activityData.user.name || 'Без имени'}</h4>
                      <p style={{ margin: '0 0 5px 0', fontSize: '14px' }}><strong>Телефон:</strong> {formatPhone(activityData.user.phone)}</p>
                      <p style={{ margin: '0 0 5px 0', fontSize: '14px' }}><strong>Последний вход:</strong> {activityData.user.last_login_at ? new Date(activityData.user.last_login_at).toLocaleString('ru-RU') : 'Никогда'}</p>
                      <p style={{ margin: 0, fontSize: '14px' }}><strong>Зарегистрирован:</strong> {new Date(activityData.user.created_at).toLocaleString('ru-RU')}</p>
                    </div>
                  </div>

                  {/* Блок 2: Клиенты */}
                  <div>
                    <h4 style={{ margin: '0 0 10px 0', borderBottom: '1px solid #eee', paddingBottom: '5px' }}>👥 Клиенты</h4>
                    
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginBottom: '10px' }}>
                      {/* 👈 Бейдж "Всего" */}
                      <div style={{ backgroundColor: '#007bff', color: 'white', padding: '5px 10px', borderRadius: '4px', fontSize: '13px', fontWeight: 'bold' }}>
                        Всего: {activityData.clients.total}
                      </div>
                    </div>

                    <p style={{ margin: '0 0 5px 0', fontSize: '14px' }}><strong>Первый клиент:</strong> {activityData.clients.first_client ? new Date(activityData.clients.first_client).toLocaleDateString('ru-RU') : '—'}</p>
                    <p style={{ margin: '0 0 10px 0', fontSize: '14px' }}><strong>Последний клиент:</strong> {activityData.clients.last_client ? new Date(activityData.clients.last_client).toLocaleDateString('ru-RU') : '—'}</p>
                    
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                      {activityData.clients.sources.map((s, i) => (
                        <span key={i} style={{ backgroundColor: '#e3f2fd', color: '#0056b3', padding: '2px 8px', borderRadius: '12px', fontSize: '12px' }}>
                          {s.source_name}: {s.count}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Блок 3: Приёмы */}
                  <div>
                    <h4 style={{ margin: '0 0 10px 0', borderBottom: '1px solid #eee', paddingBottom: '5px' }}>📅 Приёмы по статусам</h4>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
                      
                      {/* 👈 Бейдж "Всего" */}
                      <div style={{ backgroundColor: '#007bff', color: 'white', padding: '5px 10px', borderRadius: '4px', fontSize: '13px', fontWeight: 'bold' }}>
                        Всего: {activityData.appointments.reduce((sum, item) => sum + parseInt(item.count), 0)}
                      </div>

                      {/* Бейджи по статусам */}
                      {activityData.appointments.map((a, i) => (
                        <div key={i} style={{ backgroundColor: '#f1f3f5', padding: '5px 10px', borderRadius: '4px', fontSize: '13px' }}>
                          <strong>{a.status}:</strong> {a.count}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Блок 4: Услуги и Специализации */}
                  <div>
                    <h4 style={{ margin: '0 0 10px 0', borderBottom: '1px solid #eee', paddingBottom: '5px' }}>💆 Услуги и Специализации</h4>
                    <p style={{ margin: '0 0 5px 0', fontSize: '14px' }}><strong>Специализации:</strong> {activityData.specs.join(', ') || 'Не выбраны'}</p>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', marginTop: '5px' }}>
                      {activityData.services.map((s, i) => (
                        <span key={i} style={{ backgroundColor: '#e8f5e9', color: '#2e7d32', padding: '2px 8px', borderRadius: '12px', fontSize: '12px' }}>
                          {s.specialization_code}: {s.count} шт.
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Блок 5: Сессии */}
                  <div>
                    <h4 style={{ margin: '0 0 10px 0', borderBottom: '1px solid #eee', paddingBottom: '5px' }}>💻 Последние сессии (устройства)</h4>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                      {activityData.sessions.map((s, i) => (
                        <div key={i} style={{ fontSize: '12px', backgroundColor: '#f8f9fa', padding: '8px', borderRadius: '4px', border: '1px solid #eee' }}>
                          <strong>{new Date(s.created_at).toLocaleString('ru-RU')}</strong> | IP: {s.ip_address} <br/>
                          <span style={{ color: '#666' }}>{s.user_agent}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Блок 6: Логи авторизации */}
                  <div>
                    <h4 style={{ margin: '0 0 10px 0', borderBottom: '1px solid #eee', paddingBottom: '5px' }}>🔐 Логи входа (последние 10)</h4>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                      {activityData.authLogs.map((log, i) => (
                        <div key={i} style={{ fontSize: '12px', display: 'flex', justifyContent: 'space-between', borderBottom: '1px dashed #eee', paddingBottom: '3px' }}>
                          <span>{new Date(log.created_at).toLocaleString('ru-RU')}</span>
                          <span style={{ fontWeight: 'bold', color: log.status === 'success' ? '#28a745' : '#dc3545' }}>
                            {log.action} {log.details ? `(${log.details})` : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Блок 7: Последние уведомления */}
                  <div>
                    <h4 style={{ margin: '0 0 10px 0', borderBottom: '1px solid #eee', paddingBottom: '5px' }}>🔔 Последние уведомления</h4>
                    {activityData.notifications && activityData.notifications.length > 0 ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                        {activityData.notifications.map((n, i) => (
                          <div key={i} style={{ fontSize: '12px', backgroundColor: '#f8f9fa', padding: '8px', borderRadius: '4px', border: '1px solid #eee', borderLeft: n.status === 'failed' ? '4px solid #dc3545' : '4px solid #28a745' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '3px', color: '#666' }}>
                              <span>{new Date(n.created_at).toLocaleString('ru-RU')}</span>
                              <span style={{ fontWeight: 'bold', color: n.channel === 'max' ? '#0056b3' : '#28a745' }}>
                                {n.channel.toUpperCase()}
                              </span>
                            </div>
                            <div style={{ color: '#333' }}>{n.text}</div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p style={{ fontSize: '13px', color: '#666' }}>Уведомлений пока не было.</p>
                    )}
                  </div>

                  {/* Блок 8: Подписки */}
                  <div>
                    <h4 style={{ margin: '0 0 10px 0', borderBottom: '1px solid #eee', paddingBottom: '5px' }}>💎 Подписки</h4>
                    {(activityData.subs || []).length > 0 ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                        {activityData.subs.map(s => (
                          <div key={s.id} style={{ fontSize: '13px', backgroundColor: s.is_active ? '#f6fff6' : '#f8f9fa', padding: '8px', borderRadius: '4px', border: '1px solid #eee', borderLeft: s.is_active ? '4px solid #28a745' : '4px solid #adb5bd' }}>
                            <div style={{ fontWeight: 'bold' }}>
                              {planName(s.plan_code)}{s.seminar_title ? ` — ${s.seminar_title}` : ''} {s.is_active ? '🟢 активна' : '⚪ истекла'}
                            </div>
                            <div style={{ color: '#666' }}>
                              Выдана: {new Date(s.created_at).toLocaleDateString('ru-RU')}
                              {s.expires_at ? ` | до ${new Date(s.expires_at).toLocaleDateString('ru-RU')}` : ' | бессрочно'}
                            </div>
                            {s.note && <div style={{ color: '#856404' }}>📝 {s.note}</div>}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p style={{ fontSize: '13px', color: '#666' }}>Подписок нет.</p>
                    )}
                  </div>

                  {/* Блок 9: История заявок на подписки */}
                  <div>
                    <h4 style={{ margin: '0 0 10px 0', borderBottom: '1px solid #eee', paddingBottom: '5px' }}>📨 История заявок на подписки</h4>
                    {(activityData.subReqs || []).length > 0 ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                        {activityData.subReqs.map(r => (
                          <div key={r.id} style={{ fontSize: '13px', display: 'flex', justifyContent: 'space-between', borderBottom: '1px dashed #eee', paddingBottom: '3px' }}>
                            <span>
                              {planName(r.plan_code)}{r.seminar_title ? ` — ${r.seminar_title}` : ''} | {new Date(r.created_at).toLocaleString('ru-RU')}
                            </span>
                            <span style={{ fontWeight: 'bold', color: r.status === 'granted' ? '#28a745' : r.status === 'rejected' ? '#dc3545' : '#856404' }}>
                              {r.status === 'granted' ? '✅ выдана' : r.status === 'rejected' ? '❌ отклонена' : '⏳ ждёт'}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p style={{ fontSize: '13px', color: '#666' }}>Заявок на подписки не было.</p>
                    )}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}


    </div>
  );
}