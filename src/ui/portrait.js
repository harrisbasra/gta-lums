// Character portraits drawn on a canvas from a CAST member's look colours (face, hair, shirt),
// for the switcher wheel and the character cards. Cached per character.
import { CHAR_COLORS } from './mapdata.js';

const cache = new Map();

/** Returns a data URL of a size x size portrait. */
export function portrait(def, size = 160) {
  const k = `${def.id}:${size}`;
  if (cache.has(k)) return cache.get(k);
  const L = { skin: '#b98a68', shirt: '#2f5f8a', hair: '#1c1612', hairStyle: 'short', ...def.look };
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const g = cv.getContext('2d');
  const s = size / 100;
  g.scale(s, s);

  // background: the character's colour, darkened towards the bottom
  const bg = g.createLinearGradient(0, 0, 0, 100);
  bg.addColorStop(0, CHAR_COLORS[def.id] || '#888');
  bg.addColorStop(1, '#141210');
  g.fillStyle = bg;
  g.fillRect(0, 0, 100, 100);

  // long hair behind the head
  if (L.hairStyle === 'long') {
    g.fillStyle = L.hair;
    g.beginPath();
    g.ellipse(50, 50, 24, 30, 0, 0, Math.PI * 2);
    g.fill();
    g.fillRect(26, 50, 48, 32);
  }
  // shoulders and shirt
  g.fillStyle = L.shirt;
  g.beginPath();
  g.moveTo(12, 100);
  g.quadraticCurveTo(14, 74, 50, 72);
  g.quadraticCurveTo(86, 74, 88, 100);
  g.fill();
  if (L.kameez) {
    // kameez collar placket
    g.strokeStyle = 'rgba(0,0,0,.25)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(50, 76);
    g.lineTo(50, 98);
    g.stroke();
  }
  if (L.dupatta) {
    g.strokeStyle = L.dupatta;
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(28, 78);
    g.quadraticCurveTo(50, 92, 72, 78);
    g.stroke();
  }
  // neck
  g.fillStyle = shade(L.skin, -0.12);
  g.fillRect(43, 60, 14, 14);
  // face
  g.fillStyle = L.skin;
  g.beginPath();
  g.ellipse(50, 46, 18, 22, 0, 0, Math.PI * 2);
  g.fill();
  // ears
  g.beginPath();
  g.ellipse(32, 48, 3, 5, 0, 0, Math.PI * 2);
  g.ellipse(68, 48, 3, 5, 0, 0, Math.PI * 2);
  g.fill();
  // beard
  if (L.beard) {
    g.fillStyle = L.hair;
    g.globalAlpha = 0.85;
    g.beginPath();
    g.moveTo(32, 46);
    g.quadraticCurveTo(34, 72, 50, 70);
    g.quadraticCurveTo(66, 72, 68, 46);
    g.quadraticCurveTo(64, 60, 50, 58);
    g.quadraticCurveTo(36, 60, 32, 46);
    g.fill();
    g.globalAlpha = 1;
  }
  // hair on top
  g.fillStyle = L.hair;
  g.beginPath();
  g.ellipse(50, 32, 19, 12, 0, Math.PI, 0);
  g.quadraticCurveTo(70, 40, 66, 42);
  g.quadraticCurveTo(52, 30, 34, 42);
  g.quadraticCurveTo(30, 40, 31, 32);
  g.fill();
  if (L.hairStyle === 'cap') {
    g.fillStyle = L.cap || '#333';
    g.fillRect(30, 26, 40, 8);
  }
  // eyes, brows, mouth
  g.fillStyle = '#1a1410';
  g.beginPath();
  g.arc(43, 46, 1.8, 0, Math.PI * 2);
  g.arc(57, 46, 1.8, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = L.hair;
  g.lineWidth = 1.8;
  g.beginPath();
  g.moveTo(39, 41); g.lineTo(46, 40.5);
  g.moveTo(54, 40.5); g.lineTo(61, 41);
  g.stroke();
  g.strokeStyle = shade(L.skin, -0.35);
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(45, 59);
  g.quadraticCurveTo(50, 61, 55, 59);
  g.stroke();
  if (L.glasses) {
    g.strokeStyle = '#111';
    g.lineWidth = 1.6;
    g.strokeRect(37.5, 42.5, 10, 7);
    g.strokeRect(52.5, 42.5, 10, 7);
    g.beginPath();
    g.moveTo(47.5, 45); g.lineTo(52.5, 45);
    g.stroke();
  }
  const url = cv.toDataURL();
  cache.set(k, url);
  return url;
}

/** Lighten (+) or darken (-) a #rrggbb colour. */
function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(Math.min(255, Math.max(0, f < 0 ? v * (1 + f) : v + (255 - v) * f))));
  return `rgb(${c.join(',')})`;
}
