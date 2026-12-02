import test from 'node:test';
import assert from 'node:assert/strict';
import { AUTH_REQUIRED_EVENT, notifyIfAuthRequired } from '../src/services/authRequired.js';
import { describeKakaoError, describeApiError } from '../src/services/uiFeedback.js';

test('Kakao domain errors explain the registered JavaScript domain fix', () => {
  assert.match(describeKakaoError({ code: 'KOE009' }), /JavaScript 키 도메인/);
  assert.match(describeKakaoError({ error: 'KOE009' }), /localhost/);
});

test('API errors distinguish offline, gateway unavailable, and server 500 failures', () => {
  assert.match(describeApiError({ request: {}, message: 'Network Error' }), /인터넷 연결/);
  assert.match(describeApiError({ response: { status: 503 } }), /서버가 응답하지 않아요/);
  assert.match(describeApiError({ response: { status: 500 } }), /서버에서 일시적인 오류가 발생했어요/);
});

test('401 and 403 responses emit auth-required exactly once', () => {
  for (const status of [401, 403]) {
    const eventTarget = new EventTarget();
    let eventCount = 0;
    eventTarget.addEventListener(AUTH_REQUIRED_EVENT, () => { eventCount += 1; });

    assert.equal(notifyIfAuthRequired({ response: { status } }, eventTarget), true);
    assert.equal(eventCount, 1);
  }
});

test('non-auth failures do not emit auth-required', () => {
  const eventTarget = new EventTarget();
  let eventCount = 0;
  eventTarget.addEventListener(AUTH_REQUIRED_EVENT, () => { eventCount += 1; });

  assert.equal(notifyIfAuthRequired({ response: { status: 500 } }, eventTarget), false);
  assert.equal(notifyIfAuthRequired(new Error('network error'), eventTarget), false);
  assert.equal(eventCount, 0);
});
