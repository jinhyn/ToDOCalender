const sdkPromises = new Map();

function loadScript({ id, src, isReady }) {
  if (isReady()) return Promise.resolve();
  if (sdkPromises.has(id)) return sdkPromises.get(id);

  const promise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.id = id;
    script.src = src;
    script.async = true;
    script.onload = () => {
      if (isReady()) resolve();
      else reject(new Error('SDK가 로드되었지만 사용할 수 없습니다.'));
    };
    script.onerror = () => reject(new Error('SDK를 불러오지 못했습니다.'));
    document.body.appendChild(script);
  }).catch((error) => {
    sdkPromises.delete(id);
    document.getElementById(id)?.remove();
    throw error;
  });

  sdkPromises.set(id, promise);
  return promise;
}

export function loadKakaoAuthSdk() {
  return loadScript({
    id: 'kakao-auth-sdk',
    src: 'https://developers.kakao.com/sdk/js/kakao.js',
    isReady: () => Boolean(window.Kakao),
  });
}

export function loadKakaoMapSdk(appKey) {
  return loadScript({
    id: 'kakao-map-sdk',
    src: `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(appKey)}&libraries=services&autoload=false`,
    isReady: () => Boolean(window.kakao?.maps),
  });
}
