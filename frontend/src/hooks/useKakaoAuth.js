import { useState, useEffect, useCallback } from 'react';
import { loadKakaoAuthSdk } from '../services/kakaoSdk';
import { AUTH_REQUIRED_EVENT } from '../services/authRequired';
import { describeKakaoError } from '../services/uiFeedback';

const KAKAO_APP_KEY = import.meta.env.VITE_KAKAO_APP_KEY;

export function useKakaoAuth() {
  const [user, setUser] = useState(null);
  const [isSdkLoaded, setIsSdkLoaded] = useState(false);
  const [sdkError, setSdkError] = useState('');
  const [canRetrySdk, setCanRetrySdk] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);

  const checkLoginStatus = useCallback(() => {
    if (window.Kakao?.isInitialized?.() && window.Kakao.Auth.getAccessToken()) {
      window.Kakao.API.request({
        url: '/v2/user/me',
        success: (response) => setUser(response?.kakao_account?.profile || null),
        fail: (error) => {
          console.error('Failed to fetch user info', error);
          setUser(null);
          setSdkError(describeKakaoError(error));
        },
      });
    } else {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    if (!KAKAO_APP_KEY) {
      setSdkError('카카오 JavaScript 키가 설정되지 않았습니다. 관리자에게 문의해주세요.');
      setCanRetrySdk(false);
      return undefined;
    }

    let cancelled = false;
    setIsSdkLoaded(false);
    setSdkError('');
    setCanRetrySdk(false);
    loadKakaoAuthSdk()
      .then(() => {
        if (cancelled) return;
        if (!window.Kakao.isInitialized()) window.Kakao.init(KAKAO_APP_KEY);
        setIsSdkLoaded(true);
        checkLoginStatus();
      })
      .catch((error) => {
        if (cancelled) return;
        console.error('카카오 인증 SDK 로드 실패', error);
        setSdkError('카카오 로그인을 준비하지 못했습니다. 네트워크를 확인한 뒤 다시 시도해주세요.');
        setCanRetrySdk(true);
      });

    return () => { cancelled = true; };
  }, [checkLoginStatus, loadAttempt]);

  useEffect(() => {
    const handleAuthRequired = () => {
      window.Kakao?.Auth?.setAccessToken?.(null);
      setUser(null);
      setSdkError('로그인이 만료되었습니다. 카카오로 다시 로그인해주세요.');
      setCanRetrySdk(false);
    };
    window.addEventListener(AUTH_REQUIRED_EVENT, handleAuthRequired);
    return () => window.removeEventListener(AUTH_REQUIRED_EVENT, handleAuthRequired);
  }, []);

  const loginWithKakao = () => {
    if (isSdkLoaded && window.Kakao?.isInitialized?.()) {
      setSdkError('');
      window.Kakao.Auth.login({
        success: checkLoginStatus,
        fail: (error) => {
          console.error('카카오 로그인 실패', error);
          setSdkError(describeKakaoError(error));
        },
      });
    } else {
      setSdkError('Kakao SDK가 아직 준비되지 않았습니다. 잠시 후 다시 시도해주세요.');
    }
  };

  const logout = () => {
    if (isSdkLoaded && window.Kakao?.isInitialized?.() && window.Kakao.Auth.getAccessToken()) {
      window.Kakao.Auth.logout(() => setUser(null));
    } else {
      setUser(null);
    }
  };

  return {
    user,
    loginWithKakao,
    logout,
    isSdkLoaded,
    sdkError,
    canRetrySdk,
    retrySdkLoad: () => setLoadAttempt((attempt) => attempt + 1),
  };
}
