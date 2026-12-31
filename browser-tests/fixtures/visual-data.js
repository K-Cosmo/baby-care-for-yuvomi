import { previewWeek } from './preview-week.js';

export const referenceInstant = '2027-01-04T09:00:00.000Z';
export function visualEvents(childId) {
  const events = previewWeek(childId);
  const add = (type, start, end, details, notes = '') => {
    const id = `00000000-0000-4000-8000-${String(events.length + 1).padStart(12, '0')}`;
    events.push({ id, childId, type, startedAt: `2027-01-04T${start}:00.000Z`, endedAt: end ? `2027-01-04T${end}:00.000Z` : null, details, notes });
  };
  add('breastfeeding', '07:00', '07:20', { side: 'left' }, 'Synthetic nursing');
  add('breastfeeding', '08:40', null, { side: 'right' });
  add('sleep', '07:30', null, {});
  add('bottle', '06:50', null, { ml: 90, milkType: 'formula' });
  add('complementary_food', '08:00', null, { food: 'Pear', grams: 35 });
  add('diaper', '06:00', null, { kind: 'wet' });
  add('diaper', '07:10', null, { kind: 'both' });
  for (let minute = 0; minute < 12; minute++) add('note', `05:${String(minute).padStart(2, '0')}`, null, {}, `Synthetic note ${minute + 1}`);
  return events;
}
