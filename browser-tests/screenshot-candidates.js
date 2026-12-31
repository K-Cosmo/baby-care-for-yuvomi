import { historyTabName } from './labels.js';

export const screenshotWidths = [320, 1280];
export const screenshotViews = [
  ['Overview', 'overview'],
  ['Nutrition', 'nutrition'],
  ['Sleep', 'sleep-view'],
  ['Diapers', 'diapers'],
  [historyTabName, 'day history'],
  ['Statistics', 'statistics'],
];
export const screenshotForms = [
  ['Nutrition', 'Breastfeeding', 'breastfeeding'],
  ['Nutrition', 'Bottle', 'bottle'],
  ['Sleep', 'Sleep', 'sleep-capture'],
  ['Diapers', 'Diaper: Wet', 'diaper-wet'],
];
export const screenshotSettings = 'settings';
export const screenshotName = (name, width) => `${name}-${width}`;
