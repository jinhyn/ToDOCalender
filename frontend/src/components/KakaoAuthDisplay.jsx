import React from 'react';

export default function KakaoAuthDisplay({ user, loginWithKakao, logout, error, onRetry, isLoginReady = true }) {
  if (!user) {
    return (
      <main className="auth-login-card">
        <div className="auth-login-copy">
          <span>ToDOCalender</span>
          <h1>오늘의 일정을 한눈에</h1>
          <p className="auth-login-desc">연속 일정 사이의 이동시간을 계산해 부족 경고와 권장 출발시각을 미리 알려드려요.</p>
        </div>
        {error && <div className="auth-login-error" role="alert">{error}</div>}
        {onRetry && <button type="button" className="auth-retry-button" onClick={onRetry}>다시 시도</button>}
        <button type="button" className="auth-login-button" onClick={loginWithKakao} disabled={!isLoginReady}>카카오로 시작하기</button>
        <p className="auth-login-privacy">카카오 로그인으로 일정을 안전하게 분리해 저장하며, 언제든 앱 데이터를 삭제할 수 있어요.</p>
      </main>
    );
  }

  return (
    <div className="auth-user">
      <span className="auth-user-badge" aria-hidden="true">●</span>
      <span className="auth-user-name">{user.nickname}님</span>
      <button type="button" className="auth-logout-button" onClick={logout}>로그아웃</button>
    </div>
  );
}
