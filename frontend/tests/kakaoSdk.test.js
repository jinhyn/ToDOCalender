import test from 'node:test';
import assert from 'node:assert/strict';

function installBrowserMock() {
  const scripts = new Map();
  const appended = [];
  globalThis.window = {};
  globalThis.document = {
    createElement: () => ({
      remove() {
        scripts.delete(this.id);
      },
    }),
    getElementById: (id) => scripts.get(id) || null,
    body: {
      appendChild(script) {
        scripts.set(script.id, script);
        appended.push(script);
      },
    },
  };
  return { scripts, appended };
}

test('Kakao map SDK is loaded once for concurrent callers', async () => {
  const { scripts, appended } = installBrowserMock();
  const { loadKakaoMapSdk } = await import('../src/services/kakaoSdk.js');

  const firstLoad = loadKakaoMapSdk('test key');
  const secondLoad = loadKakaoMapSdk('test key');

  assert.equal(firstLoad, secondLoad);
  assert.equal(appended.length, 1);
  assert.match(appended[0].src, /appkey=test%20key/);

  window.kakao = { maps: {} };
  scripts.get('kakao-map-sdk').onload();
  await Promise.all([firstLoad, secondLoad]);
});

test('failed Kakao auth SDK load can be retried', async () => {
  const { scripts, appended } = installBrowserMock();
  const { loadKakaoAuthSdk } = await import('../src/services/kakaoSdk.js');

  const failedLoad = loadKakaoAuthSdk();
  scripts.get('kakao-auth-sdk').onerror();
  await assert.rejects(failedLoad, /불러오지 못했습니다/);
  assert.equal(scripts.has('kakao-auth-sdk'), false);

  const retriedLoad = loadKakaoAuthSdk();
  assert.equal(appended.length, 2);
  window.Kakao = {};
  scripts.get('kakao-auth-sdk').onload();
  await retriedLoad;
});
