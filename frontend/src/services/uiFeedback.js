export function describeKakaoError(error) {
  const code = String(error?.code || error?.error || error?.error_code || '').toUpperCase();
  if (code.includes('KOE009') || code.includes('KOE006')) {
    return '카카오 JavaScript 키 도메인 설정이 맞지 않습니다. 카카오 개발자 콘솔의 플랫폼 > Web 도메인에 현재 사이트 주소(https://to-do-calender.vercel.app)를 등록하고 localhost 사용 시 http://localhost:5173도 추가해주세요.';
  }
  if (code.includes('KOE004') || code.includes('KOE010')) {
    return '카카오 앱 설정에서 동의항목과 로그인 사용 설정을 확인해주세요.';
  }
  return '카카오 로그인에 실패했습니다. 네트워크와 카카오 앱 설정을 확인한 뒤 다시 시도해주세요.';
}

export function describeApiError(error) {
  if (!error?.response) return '인터넷 연결을 확인해주세요. 연결되면 다시 시도할 수 있습니다.';
  const status = error.response.status;
  if (status === 502 || status === 503 || status === 504) {
    return '서버가 응답하지 않아요. 잠시 후 다시 시도해주세요.';
  }
  if (status >= 500) return '서버에서 일시적인 오류가 발생했어요. 잠시 후 다시 시도해주세요.';
  if (status === 401 || status === 403) return '로그인이 만료되었어요. 카카오로 다시 로그인해주세요.';
  return error.response.data?.detail || '요청을 처리하지 못했어요. 다시 시도해주세요.';
}
