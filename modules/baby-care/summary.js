// Totals describe recorded entries only; sleep is clipped to the selected local day.
export function orderedEvents(events) {
  const unique = new Map();
  for (const event of events) if (!unique.has(event.id) || unique.get(event.id).revision < event.revision) unique.set(event.id, event);
  return [...unique.values()].sort((a, b) => a.startedAt === b.startedAt ? (a.id < b.id ? 1 : a.id > b.id ? -1 : 0) : (a.startedAt < b.startedAt ? 1 : -1));
}

export function formatFoodAmount(value, locale, unknownLabel, unit = 'g') {
  if (value === undefined) return unknownLabel;
  if ((typeof value === 'number' && (!Number.isFinite(value) || value < 0)) || !['number', 'string'].includes(typeof value)) throw Error('invalid_amount');
  const raw = String(value);
  if (!/^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/.test(raw)) throw Error('invalid_amount');
  const [mantissa, exponent] = raw.split('e');
  const [whole, fraction] = mantissa.split('.');
  const format = new Intl.NumberFormat(locale);
  const decimal = format.formatToParts(1.1).find(part => part.type === 'decimal').value;
  const digits = Array.from({ length: 10 }, (_, n) => new Intl.NumberFormat(locale, { useGrouping: false }).format(n));
  const fractional = fraction ? decimal + [...fraction].map(digit => digits[Number(digit)]).join('') : '';
  return `${format.format(BigInt(whole))}${fractional}${exponent === undefined ? '' : `e${exponent}`}\u00a0${unit}`;
}

export function summarize(events, from, to) {
  const result = { breastfeeding: 0, bottle: 0, volume: 0, wet: 0, stool: 0, both: 0, sleepMinutes: 0 };
  const start = Date.parse(from), end = Date.parse(to);
  for (const event of events) {
    const time = Date.parse(event.startedAt);
    if (time >= start && time < end) {
      if (event.type === 'breastfeeding') result.breastfeeding++;
      if (event.type === 'bottle') { result.bottle++; result.volume += event.details.ml; }
      if (event.type === 'diaper') result[event.details.kind]++;
    }
    if (event.type === 'sleep' && event.endedAt) {
      result.sleepMinutes += Math.max(0, Math.min(end, Date.parse(event.endedAt)) - Math.max(start, time)) / 60000;
    }
  }
  result.sleepMinutes = Math.floor(result.sleepMinutes);
  return result;
}

// Connect only adjacent known values; zero is a recorded point, not a gap.
export function lineSegments(values) {
  const known = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
  return values.slice(1).flatMap((value, index) => known(values[index]) && known(value) ? [[index, index + 1]] : []);
}
