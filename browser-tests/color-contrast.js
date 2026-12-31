// Chromium may serialize computed colors as rgb(...), color(srgb ...) or oklab(...).
// Refuse transparent or unsupported colors rather than reporting a false ratio.
export function opaqueSrgb(value) {
  const unavailable = message => Object.assign(new Error(message), { code: 'unmeasurable_color' });
  const number = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)';
  const rgb = new RegExp(`^rgba?\\(\\s*(${number})\\s*,\\s*(${number})\\s*,\\s*(${number})(?:\\s*,\\s*(${number}))?\\s*\\)$`, 'i').exec(value);
  const srgb = new RegExp(`^color\\(\\s*srgb\\s+(${number})\\s+(${number})\\s+(${number})(?:\\s*\\/\\s*(${number}))?\\s*\\)$`, 'i').exec(value);
  const oklab = new RegExp(`^oklab\\(\\s*(${number})\\s+(${number})\\s+(${number})(?:\\s*\\/\\s*(${number}))?\\s*\\)$`, 'i').exec(value);
  const match = rgb || srgb || oklab;
  if (!match) throw unavailable(`Unsupported computed color: ${value}`);
  if (match[4] !== undefined && Number(match[4]) !== 1) throw unavailable(`Non-opaque computed color: ${value}`);
  let channels = match.slice(1, 4).map(channel => Number(channel) / (rgb ? 255 : 1));
  if (oklab) {
    const [lightness, a, b] = channels;
    const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const linear = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
    if (linear.some(channel => channel < -1e-6 || channel > 1 + 1e-6)) throw unavailable(`Out-of-gamut computed color: ${value}`);
    channels = linear.map(channel => Math.max(0, Math.min(1, channel))).map(channel => channel <= 0.0031308 ? 12.92 * channel : 1.055 * channel ** (1 / 2.4) - 0.055);
  }
  if (channels.some(channel => !Number.isFinite(channel) || channel < 0 || channel > 1)) throw unavailable(`Out-of-range computed color: ${value}`);
  return channels;
}

export function relativeLuminance(value) {
  return opaqueSrgb(value).map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
    .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
}

export function contrastRatio(foreground, background) {
  const a = relativeLuminance(foreground), b = relativeLuminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
