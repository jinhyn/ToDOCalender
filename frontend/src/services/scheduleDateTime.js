export function splitDateTime(value) {
  if (!value) return { date: '', time: '' };
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return { date: '', time: '' };
  const local = new Date(parsed.getTime() - parsed.getTimezoneOffset() * 60000).toISOString();
  return { date: local.slice(0, 10), time: local.slice(11, 16) };
}

export function initialScheduleTimes(value) {
  const startValue = value ? (value.includes('T') ? value : `${value}T09:00`) : new Date().toISOString();
  const start = new Date(startValue);
  start.setMinutes(Math.ceil(start.getMinutes() / 15) * 15, 0, 0);
  return {
    start: splitDateTime(start.toISOString()),
    end: splitDateTime(new Date(start.getTime() + 30 * 60000).toISOString()),
  };
}
