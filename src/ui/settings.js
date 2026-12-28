// Player settings, kept in localStorage.
const KEY = 'gta-lums-settings-v1';
// timeScale: speed of the game clock (1 = one game day per 48 real minutes, 0 = stopped);
// weather: 'auto' (changes on its own) or pinned to 'clear' | 'smog' | 'rain' (src/world/sky.js)
export const DEFAULTS = { quality: 'medium', sensitivity: 1, invertY: false, volume: 0.7, music: 0.5, minimapRotate: true, showFps: false, fov: 62, timeScale: 1, weather: 'auto' };
export function loadSettings() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...DEFAULTS }; }
}
export function saveSettings(s) { localStorage.setItem(KEY, JSON.stringify(s)); }
