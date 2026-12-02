import React, { useState, useEffect, useCallback, useMemo } from 'react';
import api from './services/axios';
import KakaoAuthDisplay from './components/KakaoAuthDisplay';
import CategoryManager from './components/CategoryManager';
import CalendarDisplay from './components/CalendarDisplay';
import TaskPopup from './components/TaskPopup';
import ProductDashboard from './components/ProductDashboard';
import { useKakaoAuth } from './hooks/useKakaoAuth';
import './components/ProductStates.css';
import { describeApiError } from './services/uiFeedback';

export default function App() {
  const { user, loginWithKakao, logout, isSdkLoaded: isKakaoAuthSdkLoaded, sdkError, canRetrySdk, retrySdkLoad } = useKakaoAuth();
  const [filterTag, setFilterTag] = useState('전체');
  const [showPopup, setShowPopup] = useState(false);
  const [popupInitialData, setPopupInitialData] = useState(null);
  const [apiCategories, setApiCategories] = useState([]);
  const [apiTasks, setApiTasks] = useState([]);
  const [travelPlans, setTravelPlans] = useState([]);
  const [travelWarnings, setTravelWarnings] = useState([]);
  const [failedTravelSegments, setFailedTravelSegments] = useState(0);
  const [isInitialLoading, setIsInitialLoading] = useState(false);
  const [initialLoadError, setInitialLoadError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [isOffline, setIsOffline] = useState(() => typeof navigator !== 'undefined' && !navigator.onLine);
  const [notificationsEnabled, setNotificationsEnabled] = useState(() => localStorage.getItem('todo-calendar-departure-alerts') === 'true');
  const memoizedCategories = useMemo(() => apiCategories, [apiCategories]);
  useEffect(() => {
    const online = () => setIsOffline(false);
    const offline = () => setIsOffline(true);
    window.addEventListener('online', online); window.addEventListener('offline', offline);
    return () => { window.removeEventListener('online', online); window.removeEventListener('offline', offline); };
  }, []);

  const fetchCategories = useCallback(async () => { if (!user) return; const response = await api.get('categories/'); setApiCategories(response.data); }, [user]);
  const fetchTasks = useCallback(async () => {
    if (!user) return;
    const response = await api.get('tasks/');
    setApiTasks(response.data.map((task) => ({ ...task, tag: task.category_detail?.name || '일반', location: typeof task.location === 'string' ? safeParseLocation(task.location) : task.location, locationName: task.location_name || '' })));
  }, [user]);
  const fetchTravelData = useCallback(async () => {
    if (!user) return;
    try {
      const response = await api.get('tasks/travel-warnings/');
      setTravelPlans(response.data?.plans || []);
      setTravelWarnings(response.data?.warnings || []);
      setFailedTravelSegments(Number(response.data?.failed_segment_count || 0));
    } catch (error) {
      console.warn('Travel plan check failed', error);
      setTravelPlans([]);
      setTravelWarnings([]);
      setFailedTravelSegments(0);
    }
  }, [user]);
  const loadInitialData = useCallback(async () => {
    if (!user) return;
    setIsInitialLoading(true);
    setInitialLoadError('');
    try {
      await Promise.all([fetchCategories(), fetchTasks()]);
    } catch (error) {
      console.error('Initial data load failed', error);
      setInitialLoadError(describeApiError(error));
    } finally {
      setIsInitialLoading(false);
    }
  }, [user, fetchCategories, fetchTasks]);
  useEffect(() => {
    if (!user) {
      setApiCategories([]);
      setApiTasks([]);
      setTravelPlans([]);
      setTravelWarnings([]);
      setFailedTravelSegments(0);
      setFilterTag('전체');
      setSearchQuery('');
      setInitialLoadError('');
      setIsInitialLoading(false);
      return;
    }
    loadInitialData();
  }, [user, loadInitialData]);
  useEffect(() => {
    if (user && apiTasks.length >= 2) fetchTravelData();
    else {
      setTravelPlans([]);
      setTravelWarnings([]);
      setFailedTravelSegments(0);
    }
  }, [user, apiTasks, fetchTravelData]);

  useEffect(() => {
    if (!notificationsEnabled || typeof Notification === 'undefined' || Notification.permission !== 'granted') return undefined;
    const now = Date.now();
    const timers = travelPlans
      .filter((plan) => plan.reason === 'travel_time' && plan.recommended_departure_at)
      .map((plan) => {
        const delay = new Date(plan.recommended_departure_at).getTime() - now;
        if (delay <= 0 || delay > 24 * 60 * 60 * 1000) return null;
        return window.setTimeout(() => {
          new Notification('이제 출발할 시간이에요', {
            body: `${plan.next_title}까지 약 ${formatDuration(plan.travel_seconds)} 걸려요. 지금 출발하는 것이 좋아요.`,
          });
        }, delay);
      })
      .filter(Boolean);
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [notificationsEnabled, travelPlans]);

  const reorderCategories = useCallback(async (categories) => {
    const previous = apiCategories; setApiCategories(categories);
    try { const response = await api.patch('categories/reorder/', { orders: categories.map((category) => ({ id: category.id })) }); setApiCategories(response.data); }
    catch (error) { setApiCategories(previous); throw error; }
  }, [apiCategories]);
  const handleEventOperation = useCallback(async (operationInfo, operationType) => {
    const task = operationInfo.event.extendedProps.originalTask; const start = operationInfo.event.start; const end = operationInfo.event.end;
    if (!task?.id || !start) { operationInfo.revert(); return; }
    try { await api.patch(`tasks/${task.id}/`, { date: start.toISOString(), end: end ? end.toISOString() : null }); await fetchTasks(); }
    catch (error) { operationInfo.revert(); console.error(`Calendar ${operationType} failed`, error); alert(describeApiError(error)); }
  }, [fetchTasks]);
  const handleSaveTask = useCallback(async (taskData) => {
    try {
      const isEdit = !!taskData.id;
      const payload = { title: taskData.title, date: taskData.date, end: taskData.end, category: apiCategories.find((c) => c.name === taskData.tag)?.id || null, location: typeof taskData.location === 'object' ? JSON.stringify(taskData.location) : taskData.location, location_name: taskData.locationName || '' };
      if (isEdit) {
        await api.put(`tasks/${taskData.id}/`, payload);
      } else if (taskData.recurrenceType && taskData.recurrenceType !== 'none') {
        await api.post('tasks/recurring/', {
          task: payload,
          recurrence_type: taskData.recurrenceType,
          recurrence_count: taskData.recurrenceCount,
        });
      } else {
        await api.post('tasks/', payload);
      }
      await fetchTasks();
      setShowPopup(false);
    } catch (error) { alert(`저장 실패: ${describeApiError(error)}`); }
  }, [apiCategories, fetchTasks]);
  const handleDeleteTask = useCallback(async (taskId) => {
    if (!taskId || !window.confirm('정말로 삭제하시겠습니까?')) return;
    try { await api.delete(`tasks/${taskId}/`); await fetchTasks(); setShowPopup(false); } catch (error) { console.error('Delete failed', error); alert(describeApiError(error)); }
  }, [fetchTasks]);
  const handleDeleteCategory = useCallback(async (categoryId, categoryName) => {
    if (!categoryId) return; if (filterTag === categoryName) setFilterTag('전체');
    try { await api.delete(`categories/${categoryId}/`); await Promise.all([fetchCategories(), fetchTasks()]); } catch (error) { console.error('Category delete failed', error); alert(describeApiError(error)); }
  }, [filterTag, fetchCategories, fetchTasks]);
  const handleUpdateCategory = useCallback(async (categoryId, values, previousName) => {
    const response = await api.patch(`categories/${categoryId}/`, values);
    if (filterTag === previousName && response.data?.name) setFilterTag(response.data.name);
    await Promise.all([fetchCategories(), fetchTasks()]);
  }, [filterTag, fetchCategories, fetchTasks]);
  const toggleNotifications = useCallback(async () => {
    if (notificationsEnabled) {
      localStorage.setItem('todo-calendar-departure-alerts', 'false');
      setNotificationsEnabled(false);
      return;
    }
    if (typeof Notification === 'undefined') return alert('이 브라우저는 알림을 지원하지 않습니다.');
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') return alert('브라우저 알림 권한이 필요합니다. 브라우저 사이트 설정에서 알림을 허용한 뒤 다시 시도해주세요.');
    localStorage.setItem('todo-calendar-departure-alerts', 'true');
    setNotificationsEnabled(true);
  }, [notificationsEnabled]);

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const visibleTasks = useMemo(() => {
    if (!normalizedSearch) return apiTasks;
    return apiTasks.filter((task) => [task.title, task.locationName, task.tag].some((value) => String(value || '').toLowerCase().includes(normalizedSearch)));
  }, [apiTasks, normalizedSearch]);
  const warningByNextTaskId = useMemo(() => Object.fromEntries(travelWarnings.map((warning) => [warning.next_task_id, warning])), [travelWarnings]);
  if (!isKakaoAuthSdkLoaded && !sdkError) return <div className="app-loading"><div className="loading-orb">✓</div><span>캘린더를 준비하고 있어요...</span></div>;
  if (!user) return <KakaoAuthDisplay user={null} loginWithKakao={loginWithKakao} logout={logout} error={sdkError} onRetry={canRetrySdk ? retrySdkLoad : null} isLoginReady={isKakaoAuthSdkLoaded} />;

  return (
    <div className="app-shell">
      <header className="app-header"><div className="app-header-inner">
        <div className="brand-lockup"><div className="brand-mark" aria-hidden="true">✓</div><div><div className="brand-eyebrow">TO DO CALENDAR</div><h1>나의 일정</h1></div></div>
        <KakaoAuthDisplay user={user} logout={logout} loginWithKakao={loginWithKakao} />
      </div></header>
      <main className="app-main">
        {isOffline && <section className="product-state-card error" role="status" aria-live="polite"><div className="product-state-icon">⌁</div><div className="product-state-copy"><strong>인터넷 연결이 끊겼어요</strong><p>변경사항이 저장되지 않을 수 있어요. 연결을 복구한 뒤 다시 시도해주세요.</p></div><button type="button" className="product-state-action" onClick={loadInitialData}>다시 시도</button></section>}
        <section className="welcome-strip"><div><span className="welcome-kicker">오늘의 계획</span><h2>차근차근, 하나씩 해볼까요?</h2><p>일정을 정리하고 이동 시간까지 미리 확인해보세요.</p></div><div className="welcome-sun" aria-hidden="true">✦</div></section>

        {isInitialLoading && <section className="product-state-card" role="status" aria-live="polite"><div className="product-state-icon">↻</div><div><strong>일정을 불러오고 있어요</strong><p>첫 접속에서는 서버가 준비되는 데 잠시 걸릴 수 있어요.</p></div></section>}
        {initialLoadError && !isInitialLoading && <section className="product-state-card error" role="alert"><div className="product-state-icon">!</div><div className="product-state-copy"><strong>불러오기에 실패했어요</strong><p>{initialLoadError}</p></div><button type="button" className="product-state-action" onClick={loadInitialData}>다시 시도</button></section>}

        {!isInitialLoading && !initialLoadError && (
          <>
            <ProductDashboard tasks={apiTasks} plans={travelPlans} warnings={travelWarnings} failedSegmentCount={failedTravelSegments} searchQuery={searchQuery} onSearchChange={setSearchQuery} notificationsEnabled={notificationsEnabled} onToggleNotifications={toggleNotifications} onRefresh={loadInitialData} />
            <section className="category-section"><div className="section-heading"><div><h2>카테고리</h2><p>드래그해서 순서를 바꾸고, ⋯ 버튼에서 이름과 색상을 수정할 수 있어요</p></div><span className="section-badge">MY LIST</span></div>
              <CategoryManager categories={memoizedCategories} setFilterTag={setFilterTag} currentFilterTag={filterTag} reorderCategories={reorderCategories} addCategory={async (name, color) => { await api.post('categories/', { name, color }); await fetchCategories(); }} updateCategory={handleUpdateCategory} deleteCategory={handleDeleteCategory} />
            </section>
            {travelWarnings.length > 0 && <section className="travel-warning-panel" aria-label="이동시간 경고"><div className="travel-warning-heading"><span className="travel-warning-icon">!</span><div><strong>이동시간을 조금 확인해주세요</strong><div className="travel-warning-subtitle">앞으로 예정된 일정 중 이동할 시간이 부족한 경우만 보여드려요.</div></div></div><div className="travel-warning-list">{travelWarnings.slice(0, 3).map((warning) => <div className="travel-warning-item" key={`${warning.previous_task_id}-${warning.next_task_id}`}><div><strong>{warning.previous_title}</strong><span className="warning-arrow">→</span><strong>{warning.next_title}</strong></div><span className="travel-warning-date">{formatScheduleDate(warning.next_start)}</span>{warning.reason === 'overlap' ? <span>일정 시간이 겹칩니다.</span> : <><span>이동 예상 {formatDuration(warning.travel_seconds)} · 이동 가능 {formatDuration(warning.available_seconds)} · <b>{formatDuration(warning.deficit_seconds)} 부족</b></span>{warning.recommended_departure_at && <span><b>권장 출발 {formatScheduleDate(warning.recommended_departure_at)}</b></span>}</>}</div>)}</div></section>}
            {apiTasks.length === 0 && !normalizedSearch && <section className="product-state-card empty"><div className="product-state-icon">＋</div><div className="product-state-copy"><strong>아직 등록된 일정이 없어요</strong><p>첫 일정을 만들고 장소를 등록하면 이동시간까지 함께 확인할 수 있어요.</p></div><button type="button" className="product-state-action" onClick={() => { setPopupInitialData({ defaultDate: todayLocalDate() }); setShowPopup(true); }}>첫 일정 추가</button></section>}
            {normalizedSearch && visibleTasks.length === 0 && <section className="product-state-card empty"><div className="product-state-icon">⌕</div><div className="product-state-copy"><strong>검색 결과가 없어요</strong><p>일정 제목, 장소 또는 카테고리 이름으로 다시 검색해보세요.</p></div><button type="button" className="product-state-action" onClick={() => setSearchQuery('')}>검색어 지우기</button></section>}
            <section className="calendar-card"><CalendarDisplay tasks={visibleTasks} categories={memoizedCategories} filterTag={filterTag} travelWarnings={warningByNextTaskId}
              onDateClick={(info) => { setPopupInitialData({ defaultDate: info.dateStr }); setShowPopup(true); }}
              onEventClick={(info) => { const task = info.event.extendedProps.originalTask; setPopupInitialData({ task, onDelete: handleDeleteTask, travelWarning: warningByNextTaskId[task.id] }); setShowPopup(true); }} onEventOperation={handleEventOperation} /></section>
          </>
        )}
      </main>
      {showPopup && <TaskPopup key="task-popup-stable" show={showPopup} onClose={() => setShowPopup(false)} onSave={handleSaveTask} categories={memoizedCategories} initialData={popupInitialData} />}
    </div>
  );
}

function formatDuration(seconds) { const minutes = Math.max(0, Math.ceil((seconds || 0) / 60)); if (minutes < 60) return `${minutes}분`; const hours = Math.floor(minutes / 60); const rest = minutes % 60; return rest ? `${hours}시간 ${rest}분` : `${hours}시간`; }
function formatScheduleDate(value) { if (!value) return ''; const date = new Date(value); if (Number.isNaN(date.getTime())) return ''; return date.toLocaleString('ko-KR', { month: 'long', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }); }
function safeParseLocation(value) { try { return JSON.parse(value); } catch { return value; } }
function todayLocalDate() { const now = new Date(); return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
