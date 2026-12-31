// Synthetic events for 28 Dec 2026–3 Jan 2027, Europe/Berlin (UTC+01:00).
export function previewWeek(childId) {
  const days = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'];
  const entries = [];
  const time = (day, hm) => new Date(`${day}T${hm}:00+01:00`).toISOString();
  const add = (type, startedAt, endedAt, details, notes = '') => {
    const id = `00000000-0000-4000-8000-${String(entries.length + 1).padStart(12, '0')}`;
    entries.push({ id, childId, type, startedAt, endedAt, details, notes });
  };
  for (const [i, day] of days.entries()) {
    const next = days[i + 1] ?? '2027-01-04';
    for (const [j, start] of ['05:30', '09:00', '12:00', '16:00', '20:00'].entries()) {
      const unknown = i === 1 && j === 2;
      const endMinute = 10 + (i + j) % 4 * 5;
      const end = new Date(Date.parse(time(day, start)) + endMinute * 60000).toISOString();
      add('breastfeeding', time(day, start), unknown ? null : end, { side: ['left', 'right', 'both', 'unknown'][(i + j) % 4], ...(unknown ? { durationUnknown: true } : {}) }, i % 3 === 0 && j === 0 ? 'Synthetic note' : '');
    }
    for (const [j, start] of ['06:10', '10:10', '14:10', '18:10'].entries()) add('bottle', time(day, start), null, { ml: i === 2 && j === 0 ? 0 : 60 + (i * 13 + j * 17) % 100, milkType: 'formula' });
    for (const [j, start] of ['11:10', '17:10'].entries()) {
      const details = { food: ['Pear', 'Carrot', 'Potato', 'Apple'][(i + j) % 4] };
      if (!(i === 3 && j === 0)) details.grams = i === 4 && j === 1 ? 0 : 20 + (i * 7 + j * 11) % 50;
      add('complementary_food', time(day, start), null, details);
    }
    add('sleep', time(day, '01:10'), time(day, ['02:40', '02:55', '03:05', '03:20', '03:10', '02:50', '03:15'][i]), {});
    add('sleep', time(day, '13:15'), time(day, ['13:50', '14:00', '14:20', '14:10', '13:45', '14:15', '14:05'][i]), {});
    add('sleep', time(day, '22:30'), time(next, '00:30'), {});
    const diaperTimes = ['03:20', '05:00', '07:00', '09:30', '11:45', '15:00', '19:00', '21:10', '21:40'];
    for (const [j, start] of diaperTimes.slice(0, 5 + i % 5).entries()) add('diaper', time(day, start), null, { kind: ['wet', 'stool', 'both'][(i + j) % 3] });
  }
  return entries;
}

// Render diagnostics use a completed prior week without changing either clock.
export function diagnosticWeek(childId, now) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(now));
  const part = name => Number(parts.find(item => item.type === name).value);
  const target = new Date(Date.UTC(part('year'), part('month') - 1, part('day')));
  target.setUTCDate(target.getUTCDate() - (target.getUTCDay() + 6) % 7 - 7);
  const shift = target.getTime() - Date.UTC(2026, 11, 28);
  return previewWeek(childId).map(event => ({ ...event,
    startedAt: new Date(Date.parse(event.startedAt) + shift).toISOString(),
    endedAt: event.endedAt ? new Date(Date.parse(event.endedAt) + shift).toISOString() : null,
  }));
}
