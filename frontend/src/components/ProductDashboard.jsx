import React from 'react';
import './ProductDashboard.css';
import './ProductFeedback.css';

export default function ProductDashboard({ tasks, plans = [], warnings = [], failedSegmentCount = 0 }) {
  const today = localDateKey(new Date());
  const todayTasks = tasks
    .filter((task) => localDateKey(new Date(task.date)) === today)
    .sort((a, b) => new Date(a.date) - new Date(b.date));
  const now = new Date();
  const nextTask = todayTasks.find((task) => new Date(task.date) > now);
  const nextDeparture = plans
    .filter((plan) => plan.reason === 'travel_time' && plan.recommended_departure_at && new Date(plan.recommended_departure_at) > now)
    .sort((a, b) => new Date(a.recommended_departure_at) - new Date(b.recommended_departure_at))[0];
  const todayPlan = plans
    .filter((plan) => localDateKey(new Date(plan.next_start)) === today && plan.recommended_departure_at)
    .sort((a, b) => new Date(b.next_start) - new Date(a.next_start))[0];
  const displayPlan = nextDeparture || todayPlan;

  return (
    <section className="product-dashboard" aria-label="오늘 일정 요약">
      <div className="product-dashboard-summary">
        <div>
          <span className="product-dashboard-label">오늘 일정</span>
          <strong>{todayTasks.length}개</strong>
        </div>
        <div>
          <span className="product-dashboard-label">이동 경고</span>
          <strong>{warnings.length}개</strong>
        </div>
        <div className="product-dashboard-next">
          <span className="product-dashboard-label">다음 일정</span>
          <strong>{nextTask ? `${formatTime(nextTask.date)} ${nextTask.title}` : '오늘 예정 없음'}</strong>
        </div>
        <div className="product-dashboard-departure">
          <span className="product-dashboard-label">{nextDeparture ? '다음 권장 출발' : todayPlan ? '오늘 권장 출발' : '다음 권장 출발'}</span>
          <strong>{displayPlan ? `${formatDateTime(displayPlan.recommended_departure_at)} · ${displayPlan.next_title}` : '예정 없음'}</strong>
          {displayPlan && (
            <small>
              {displayPlan.reason === 'overlap'
                ? '일정 시간이 겹쳐요'
                : `예상 이동 ${formatDuration(displayPlan.travel_seconds)}`}
            </small>
          )}
        </div>
      </div>
      {failedSegmentCount > 0 && (
        <div className="product-feedback" role="status" aria-live="polite">
          {`일부 구간(${failedSegmentCount}건)의 이동시간을 계산하지 못했습니다. 잠시 후 새로고침하거나 지도에서 직접 확인해 주세요.`}
        </div>
      )}
    </section>
  );
}

function localDateKey(date) {
  if (Number.isNaN(date.getTime())) return '';
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function formatTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function formatDateTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
}

function formatDuration(seconds) {
  const minutes = Math.max(0, Math.ceil((seconds || 0) / 60));
  if (minutes < 60) return `${minutes}분`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}시간 ${rest}분` : `${hours}시간`;
}
