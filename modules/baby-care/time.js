const pad = n => String(n).padStart(2, '0');
export const localInput = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
export const localDay = date => localInput(date).slice(0, 10);
export const sameLocal = (value, instant) => value === localInput(new Date(instant));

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
