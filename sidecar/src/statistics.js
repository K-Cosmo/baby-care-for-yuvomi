import { DecimalSum } from './decimal-sum.js';

const fail = () => { throw Object.assign(new Error('invalid_input'), { code: 'invalid_input' }); };

export function statistics(db, boundaries, asOf, childId) {
  if (!Array.isArray(boundaries) || boundaries.length < 2 || boundaries.length > 8) fail();
  const times = boundaries.map(value => Date.parse(value));
  if (times.some(value => !Number.isFinite(value)) || times.at(-1) - times[0] > 8 * 86400000 ||
      times.some((value, i) => i && (value <= times[i - 1] || value - times[i - 1] > 48 * 3600000))) fail();
  const days = times.slice(0, -1).map((from, i) => ({
    from: new Date(from).toISOString(), to: new Date(times[i + 1]).toISOString(),
    breastfeeding: { count: 0, sides: { left: 0, right: 0, both: 0, unknown: 0 }, unknownDuration: 0, completedMs: 0, ongoingMs: 0 },
    bottle: { count: 0, ml: 0 }, complementaryFood: { count: 0, grams: 0, unknownAmount: 0 }, diapers: { total: 0, wet: 0, stool: 0, both: 0 },
    sleep: { completedCount: 0, completedMs: 0, ongoingMs: 0, timeline: { complete: true, segments: [] } },
  }));
  const amounts = days.map(() => ({ bottleMl: new DecimalSum(), foodGrams: new DecimalSum() }));
  const periodAmounts = { bottleMl: new DecimalSum(), foodGrams: new DecimalSum() };
  // Each stream arrives in start order. Union intervals once even if stored data overlap.
  const coverage = days.map(() => Object.fromEntries(['breastfeeding', 'sleep'].map(type => [type, {
    all: { end: -Infinity, ms: 0 }, completed: { end: -Infinity, ms: 0 },
  }])));
  const add = (target, start, end) => { if (end > target.end) target.ms += Math.max(0, end - Math.max(start, target.end)); target.end = Math.max(target.end, end); };
  if (!Number.isSafeInteger(childId) || childId < 1) fail();
  const child = db.prepare('SELECT id FROM children WHERE id=?').get(childId);
  if (!child) throw Object.assign(new Error('not_found'), { code: 'not_found' });
  const from = new Date(times[0]).toISOString(), to = new Date(times.at(-1)).toISOString();
  const rows = db.prepare(`SELECT type,started_at,ended_at,details FROM events WHERE child_id=? AND type IN ('breastfeeding','bottle','complementary_food','diaper','sleep') AND started_at<? AND (started_at>=? OR (type IN ('sleep','breastfeeding') AND COALESCE(json_extract(details,'$.durationUnknown'),0)<>1 AND (ended_at IS NULL OR ended_at>?))) ORDER BY started_at,id`).iterate(child.id, to, from, from);
  for (const row of rows) {
    const start = Date.parse(row.started_at), end = row.ended_at ? Date.parse(row.ended_at) : asOf;
    const details = JSON.parse(row.details);
    if (!Number.isFinite(start) || !Number.isFinite(end) || (row.ended_at && end < start) || !details || typeof details !== 'object' || Array.isArray(details) ||
        (row.type === 'breastfeeding' && !['left', 'right', 'both', 'unknown'].includes(details.side)) ||
        (row.type === 'bottle' && (!Number.isFinite(details.ml) || details.ml < 0 || details.ml > 2000)) ||
        (row.type === 'complementary_food' && (typeof details.food !== 'string' || !details.food.trim() || details.food.length > 200 || ('grams' in details && (!Number.isFinite(details.grams) || details.grams < 0 || details.grams > 2000)))) ||
        (row.type === 'diaper' && !['wet', 'stool', 'both'].includes(details.kind))) throw Error('Invalid stored event');
    for (let i = 0; i < days.length; i++) {
      const day = days[i], a = times[i], b = times[i + 1];
      if (start >= a && start < b) {
        if (row.type === 'breastfeeding') { day.breastfeeding.count++; day.breastfeeding.sides[details.side]++; if (details.durationUnknown) day.breastfeeding.unknownDuration++; }
        if (row.type === 'bottle') { day.bottle.count++; amounts[i].bottleMl.add(details.ml); periodAmounts.bottleMl.add(details.ml); }
        if (row.type === 'complementary_food') { day.complementaryFood.count++; if ('grams' in details) { amounts[i].foodGrams.add(details.grams); periodAmounts.foodGrams.add(details.grams); } else day.complementaryFood.unknownAmount++; }
        if (row.type === 'diaper') { day.diapers.total++; day.diapers[details.kind]++; }
        if (row.type === 'sleep' && row.ended_at) day.sleep.completedCount++;
      }
      if ((row.type === 'sleep' || row.type === 'breastfeeding') && !details.durationUnknown) {
        const x = Math.max(start, a), y = Math.min(end, b, asOf);
        if (y > x) { add(coverage[i][row.type].all, x, y); if (row.ended_at) add(coverage[i][row.type].completed, x, y); }
      }
    }
  }
  for (let i = 0; i < days.length; i++) {
    days[i].bottle.ml = Number(amounts[i].bottleMl.toString());
    days[i].complementaryFood.grams = Number(amounts[i].foodGrams.toString());
  }
  for (let i = 0; i < days.length; i++) for (const type of ['breastfeeding', 'sleep']) {
    const values = coverage[i][type]; days[i][type].completedMs = values.completed.ms;
    days[i][type].ongoingMs = values.all.ms - values.completed.ms;
  }
  const before = db.prepare("SELECT started_at,ended_at FROM events WHERE child_id=? AND type='sleep' AND ended_at IS NOT NULL AND ended_at<=? ORDER BY ended_at DESC,started_at DESC LIMIT 1").get(child.id, from);
  const sleeps = db.prepare("SELECT started_at,ended_at FROM events WHERE child_id=? AND type='sleep' AND started_at<? AND (ended_at IS NULL OR ended_at>?) ORDER BY started_at,id LIMIT 502").all(child.id, to, from);
  const after = db.prepare("SELECT started_at,ended_at FROM events WHERE child_id=? AND type='sleep' AND started_at>=? ORDER BY started_at,id LIMIT 1").get(child.id, to);
  if (sleeps.length > 500) for (const day of days) day.sleep.timeline.complete = false;
  else {
    const groups = [];
    for (const item of [before, ...sleeps, after].filter(Boolean).sort((a, b) => a.started_at.localeCompare(b.started_at))) {
      const start = Date.parse(item.started_at), end = Math.min(item.ended_at ? Date.parse(item.ended_at) : asOf, asOf);
      const previous = groups.at(-1);
      if (previous && start <= previous.end) {
        previous.end = Math.max(previous.end, end);
        if (item.ended_at) previous.completedEnd = Math.max(previous.completedEnd, end);
        else previous.activeStart = Math.min(previous.activeStart, start);
      } else groups.push({ start, end, completedEnd: item.ended_at ? end : -Infinity, activeStart: item.ended_at ? Infinity : start });
    }
    for (let i = 0; i < days.length; i++) {
      const segments = days[i].sleep.timeline.segments;
      const append = (kind, a, b) => { const start = Math.max(a, times[i]), end = Math.min(b, times[i + 1], asOf); if (end > start) segments.push({ kind, from: new Date(start).toISOString(), to: new Date(end).toISOString() }); };
      for (let n = 0; n < groups.length; n++) {
        const current = groups[n];
        if (n && groups[n - 1].activeStart === Infinity) append('wake', groups[n - 1].end, current.start);
        const split = Math.min(current.end, Math.max(current.start, current.completedEnd, current.activeStart === Infinity ? current.end : current.activeStart));
        append('sleep', current.start, split);
        append('ongoing', split, current.end);
      }
      if (segments.length > 500) days[i].sleep.timeline = { complete: false, segments: [] };
    }
  }
  const latest = type => db.prepare(`SELECT started_at FROM events WHERE child_id=? AND type IN (${type === 'meal' ? "'breastfeeding','bottle','complementary_food'" : "'diaper'"}) ORDER BY started_at DESC,id DESC LIMIT 1`).get(child.id)?.started_at ?? null;
  const lastSleepEndAt = db.prepare("SELECT ended_at FROM events WHERE child_id=? AND type='sleep' AND ended_at IS NOT NULL ORDER BY ended_at DESC LIMIT 1").get(child.id)?.ended_at ?? null;
  const activeSleep = !!db.prepare("SELECT 1 FROM events WHERE child_id=? AND type='sleep' AND ended_at IS NULL LIMIT 1").get(child.id);
  const exactAmounts = { days: amounts.map(day => ({ bottleMl: day.bottleMl.toString(), foodGrams: day.foodGrams.toString() })), bottleMl: periodAmounts.bottleMl.toString(), foodGrams: periodAmounts.foodGrams.toString() };
  return { asOf: new Date(asOf).toISOString(), days, exactAmounts, latestMealAt: latest('meal'), latestDiaperAt: latest('diaper'), lastSleepEndAt, activeSleep };
}
