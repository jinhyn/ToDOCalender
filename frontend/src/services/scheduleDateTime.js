export const TIME_OPTIONS = Array.from({ length: 24 * 4 }, (_, index) => {
  const hour = String(Math.floor(index / 4)).padStart(2, '0');
  const minute = String((index % 4) * 15).padStart(2, '0');
  return `${hour}:${minute}`;
});

export function buildTimeOptions(...extraTimes) {
  const options = new Set(TIME_OPTIONS);
  for (const value of extraTimes) {
    if (typeof value === 'string' && /^\d{2}:\d{2}$/.test(value)) {
      options.add(value);
    }
  }
  return Array.from(options).sort();
}

export function toIsoScheduleDateTime(date, time) {
  if (!date || !time) return null;
  const parsed = new Date(`${date}T${time}`);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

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
