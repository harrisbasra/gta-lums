// Player settings, kept in localStorage.
const KEY = 'gta-lums-settings-v1';
export const DEFAULTS = { quality: 'medium', sensitivity: 1, invertY: false, volume: 0.7, music: 0.5, minimapRotate: true, showFps: false, fov: 62 };
export function loadSettings() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...DEFAULTS }; }
}
export function saveSettings(s) { localStorage.setItem(KEY, JSON.stringify(s)); }
