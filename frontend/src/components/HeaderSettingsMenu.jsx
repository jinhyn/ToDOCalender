import React, { useEffect, useRef, useState } from 'react';
import api from '../services/axios';
import { exportIcs, parseIcs } from '../services/ics';
import { describeApiError } from '../services/uiFeedback';

export default function HeaderSettingsMenu({ tasks, notificationsEnabled, onToggleNotifications, onRefresh, onFeedback, onDeleteAccount }) {
  const [open, setOpen] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const containerRef = useRef(null);
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const handlePointerDown = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const importCalendar = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setIsImporting(true);
    try {
      const text = await file.text();
      const events = parseIcs(text).slice(0, 100);
      if (!events.length) throw new Error('가져올 일정을 찾지 못했습니다.');
      await api.post('tasks/bulk/', { tasks: events });
      if (onRefresh) await onRefresh();
      onFeedback?.(`${events.length}개의 일정을 가져왔습니다. 장소 좌표가 없는 일정은 필요할 때 장소를 다시 선택해주세요.`);
      setOpen(false);
    } catch (error) {
      const detail = error.response?.data?.errors || error.response?.data?.tasks;
      onFeedback?.(detail ? `가져오기 실패: ${JSON.stringify(detail)}` : `가져오기 실패: ${describeApiError(error)}`);
    } finally {
      setIsImporting(false);
    }
  };

  const deleteAccountData = async () => {
    if (onDeleteAccount) return onDeleteAccount();
    if (!window.confirm('ToDOCalender에 저장한 일정, 카테고리, 즐겨찾는 장소가 모두 삭제됩니다. 계속할까요?')) return;
    if (!window.confirm('삭제한 앱 데이터는 복구할 수 없습니다. 정말 삭제할까요?')) return;
    try {
      await api.delete('account/');
      localStorage.removeItem('todo-calendar-departure-alerts');
      const reload = () => window.location.reload();
      if (window.Kakao?.Auth?.logout) {
        try {
          const result = window.Kakao.Auth.logout(reload);
          if (result?.then) result.finally(reload);
          else window.setTimeout(reload, 800);
        } catch {
          reload();
        }
      } else {
        reload();
      }
    } catch (error) {
      onFeedback?.(`앱 데이터를 삭제하지 못했습니다. ${describeApiError(error)}`);
    }
  };

  return (
    <div className="header-settings" ref={containerRef}>
      <button
        type="button"
        className={`header-settings-button${open ? ' open' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="설정 메뉴"
        onClick={() => setOpen((prev) => !prev)}
      >
        <span aria-hidden="true">⚙</span>
        <span>설정</span>
      </button>
      {open && (
        <div className="header-settings-popover" role="menu" aria-label="앱 설정">
          <button
            type="button"
            role="menuitem"
            className={`header-settings-item${notificationsEnabled ? ' active' : ''}`}
            onClick={async () => {
              await onToggleNotifications?.();
            }}
          >
            <span>{notificationsEnabled ? '출발 알림 켜짐' : '출발 알림 켜기'}</span>
            <small>{notificationsEnabled ? '권장 출발 시각에 알림' : '권한 허용 후 알림 받기'}</small>
          </button>
          <button
            type="button"
            role="menuitem"
            className="header-settings-item"
            onClick={() => {
              exportIcs(tasks);
              onFeedback?.(`${tasks.length}개의 일정을 ICS 파일로 내보냈습니다.`);
              setOpen(false);
            }}
          >
            <span>ICS 내보내기</span>
            <small>{tasks.length}개 일정 저장</small>
          </button>
          <button
            type="button"
            role="menuitem"
            className="header-settings-item"
            disabled={isImporting}
            onClick={() => fileInputRef.current?.click()}
          >
            <span>{isImporting ? 'ICS 가져오는 중…' : 'ICS 가져오기'}</span>
            <small>Google·Apple·Outlook 캘린더</small>
          </button>
          <div className="header-settings-divider" role="separator" />
          <button
            type="button"
            role="menuitem"
            className="header-settings-item danger"
            onClick={deleteAccountData}
          >
            <span>내 앱 데이터 삭제</span>
            <small>모든 일정·카테고리 초기화</small>
          </button>
        </div>
      )}
      <input ref={fileInputRef} type="file" accept=".ics,text/calendar" hidden onChange={importCalendar} />
    </div>
  );
}
