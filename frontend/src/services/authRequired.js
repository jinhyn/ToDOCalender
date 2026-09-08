export const AUTH_REQUIRED_EVENT = 'kakao-auth-required';

export function notifyIfAuthRequired(error, eventTarget = window) {
  const status = error?.response?.status;
  if (status !== 401 && status !== 403) return false;

  eventTarget.dispatchEvent(new Event(AUTH_REQUIRED_EVENT));
  return true;
}
