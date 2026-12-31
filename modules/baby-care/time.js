const pad = n => String(n).padStart(2, '0');
export const localInput = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
export const localDay = date => localInput(date).slice(0, 10);
export const sameLocal = (value, instant) => value === localInput(new Date(instant));

export function elapsedParts(milliseconds) {
  if (!Number.isFinite(milliseconds)) throw Error('invalid_time');
  const minutes = Math.max(0, Math.floor(milliseconds / 60000));
  if (minutes < 60) return [['minute', minutes]];
  if (minutes < 1440) return [['hour', Math.floor(minutes / 60)], ['minute', minutes % 60]];
  return [['day', Math.floor(minutes / 1440)], ['hour', Math.floor(minutes / 60) % 24]];
}

export function formatDuration(milliseconds, locale) {
  if (!Number.isFinite(milliseconds)) throw Error('invalid_time');
  const total = Math.max(0, Math.floor(milliseconds / 60000));
  const parts = [['day', Math.floor(total / 1440)], ['hour', Math.floor(total / 60) % 24], ['minute', total % 60]];
  const nonzero = parts.filter(([, value]) => value > 0);
  return (nonzero.length ? nonzero : [['minute', 0]]).map(([unit, value]) => new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'short' }).format(value)).join(' ');
}

export function fromLocal(value) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value)) throw Error('invalid_time');
  const normalized = value;
  const date = new Date(normalized);
  if (!Number.isFinite(date.getTime()) || localInput(date) !== normalized) throw Error('invalid_time');
  // Refuse ambiguous wall-clock inputs rather than choosing an offset silently.
  for (let minutes = -180; minutes <= 180; minutes++) {
    if (minutes && localInput(new Date(date.getTime() + minutes * 60000)) === normalized) throw Error('invalid_time');
  }
  return date.toISOString();
}

export function boundaries(day) {
  if (!/^\d{4}-\d\d-\d\d$/.test(day)) throw Error('invalid_time');
  const [year, month, date] = day.split('-').map(Number);
  const start = new Date(year, month - 1, date);
  if (localDay(start) !== day) throw Error('invalid_time');
  const end = new Date(year, month - 1, date + 1);
  return [start.toISOString(), end.toISOString()];
}

export function periodBoundaries(day, mode) {
  if (!['day', 'week'].includes(mode)) throw Error('invalid_time');
  const [year, month, date] = day.split('-').map(Number);
  const start = new Date(year, month - 1, date);
  if (localDay(start) !== day) throw Error('invalid_time');
  if (mode === 'week') start.setDate(start.getDate() - (start.getDay() + 6) % 7);
  return Array.from({ length: mode === 'week' ? 8 : 2 }, (_, index) => {
    const current = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
    return boundaries(localDay(current))[0];
  });
}

export function timelineTicks(from, to) {
  const start = new Date(from), end = new Date(to);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) throw Error('invalid_time');
  const ticks = [start.getTime()];
  for (const hour of [6, 12, 18]) {
    const time = new Date(start.getFullYear(), start.getMonth(), start.getDate(), hour).getTime();
    if (time > ticks.at(-1) && time < end.getTime()) ticks.push(time);
  }
  ticks.push(end.getTime());
  return ticks;
}

export function hasOffsetTransition(from, to) {
  const start = Date.parse(from), end = Date.parse(to);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) throw Error('invalid_time');
  const offset = new Date(start).getTimezoneOffset();
  for (let time = start + 1800000; time < end; time += 1800000) if (new Date(time).getTimezoneOffset() !== offset) return true;
  return new Date(end - 1).getTimezoneOffset() !== offset;
}
