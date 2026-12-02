import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTimeOptions,
  initialScheduleTimes,
  splitDateTime,
  toIsoScheduleDateTime,
} from '../src/services/scheduleDateTime.js';

test('month date defaults to 09:00 for thirty minutes', () => {
  assert.deepEqual(initialScheduleTimes('2026-10-11'), {
    start: { date: '2026-10-11', time: '09:00' },
    end: { date: '2026-10-11', time: '09:30' },
  });
});

test('time-grid selection preserves local time and crosses midnight', () => {
  assert.deepEqual(initialScheduleTimes('2026-10-11T23:45:00'), {
    start: { date: '2026-10-11', time: '23:45' },
    end: { date: '2026-10-12', time: '00:15' },
  });
});

test('API timestamps are displayed in the browser timezone', () => {
  const value = '2026-10-11T01:00:00Z';
  const date = new Date(value);
  assert.equal(splitDateTime(value).time,
    `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`);
});

test('buildTimeOptions preserves non-15-minute times in sorted order without duplicates', () => {
  const options = buildTimeOptions('09:10', '09:30');
  assert.equal(options.length, 97);
  assert.equal(options.indexOf('09:10'), options.indexOf('09:00') + 1);
  assert.equal(options.filter((time) => time === '09:30').length, 1);
});

test('toIsoScheduleDateTime serializes local date and time as valid ISO-8601 UTC', () => {
  const iso = toIsoScheduleDateTime('2026-12-02', '09:30');
  assert.ok(iso && iso.endsWith('Z'));
  assert.equal(new Date(iso).getTime(), new Date('2026-12-02T09:30').getTime());
  assert.equal(toIsoScheduleDateTime('', '09:30'), null);
});
