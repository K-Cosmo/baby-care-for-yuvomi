// Totals describe recorded entries only; sleep is clipped to the selected local day.
export function orderedEvents(events) {
  const unique = new Map();
  for (const event of events) if (!unique.has(event.id) || unique.get(event.id).revision < event.revision) unique.set(event.id, event);
  return [...unique.values()].sort((a, b) => a.startedAt === b.startedAt ? (a.id < b.id ? 1 : a.id > b.id ? -1 : 0) : (a.startedAt < b.startedAt ? 1 : -1));
}

// Every segment shares the same zero-based scale, including stacked categories.
export function barPercentages(rows) {
  const max = Math.max(0, ...rows.map(row => row.reduce((sum, value) => sum + value, 0)));
  return rows.map(row => row.map(value => max ? value * 100 / max : 0));
}

export function formatFoodAmount(value, locale, unknownLabel) {
  if (value === undefined) return unknownLabel;
  if (!Number.isFinite(value) || value < 0) throw Error('invalid_amount');
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
  return value > 0 && value < 0.001 ? `< ${format.format(0.001)} g` : `${format.format(value)} g`;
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
