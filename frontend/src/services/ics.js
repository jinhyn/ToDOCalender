function localDateKey(date) {
  if (Number.isNaN(date.getTime())) return '';
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function toIcsDate(date) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function escapeIcs(value) {
  return String(value)
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function unescapeIcs(value) {
  return String(value)
    .replace(/\\n/g, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\');
}

function parseIcsDate(value) {
  if (!value) return null;
  const match = value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?)?(Z)?$/);
  if (!match) return null;
  const [, year, month, day, hour = '00', minute = '00', second = '00', utc] = match;
  const date = utc
    ? new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second)))
    : new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function exportIcs(tasks) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ToDOCalender//KO', 'CALSCALE:GREGORIAN'];
  tasks.forEach((task) => {
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:todo-calendar-${task.id}@local`);
    lines.push(`DTSTAMP:${toIcsDate(new Date())}`);
    lines.push(`DTSTART:${toIcsDate(new Date(task.date))}`);
    if (task.end) lines.push(`DTEND:${toIcsDate(new Date(task.end))}`);
    lines.push(`SUMMARY:${escapeIcs(task.title || '일정')}`);
    if (task.locationName) lines.push(`LOCATION:${escapeIcs(task.locationName)}`);
    lines.push('END:VEVENT');
  });
  lines.push('END:VCALENDAR');
  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `todo-calendar-${localDateKey(new Date())}.ics`;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function parseIcs(text) {
  const unfolded = text.replace(/\r?\n[ \t]/g, '');
  return unfolded.split('BEGIN:VEVENT').slice(1).map((chunk) => {
    const block = chunk.split('END:VEVENT')[0] || '';
    const values = Object.fromEntries(block.split(/\r?\n/).map((line) => {
      const index = line.indexOf(':');
      if (index < 0) return ['', ''];
      return [line.slice(0, index).split(';')[0], line.slice(index + 1)];
    }).filter(([key]) => key));
    const start = parseIcsDate(values.DTSTART);
    if (!start) return null;
    const end = parseIcsDate(values.DTEND);
    return {
      title: unescapeIcs(values.SUMMARY || '가져온 일정'),
      date: start,
      end: end || start,
      category: null,
      location: null,
      location_name: unescapeIcs(values.LOCATION || ''),
    };
  }).filter(Boolean);
}
