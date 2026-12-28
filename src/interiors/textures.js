// Procedural canvas textures for the interiors: floors, walls, wood, fabric, book spines, signs and
// posters. All drawn at start of the first visit (nothing ships as an image), each with a bump map
// where depth matters. Colours are sampled by eye from the reference photos listed in
// docs/INTERIORS.md. Every text and picture on a sign is original.
import * as THREE from 'three';
import { makeTex, brickTexture, plasterTexture, rng, canvasTexture } from '../core/textures.js';

const shade = (c, k) => {
  const col = new THREE.Color(c);
  col.offsetHSL(0, 0, k);
  return `#${col.getHexString()}`;
};

/** Random grey floor tiles in a loose checker (PDC renovation 2023, pdc_ar24_gas_02/05): 256 px = 2.4 m, 60 cm tiles. */
export function checkerTiles(seed = 101) {
  return makeTex(256, 256, (ctx, bump, w, h, rand) => {
    const n = 4, s = w / n;
    const tones = ['#adaeab', '#97989a', '#c2c2be', '#8c8d8b', '#b6b6b2'];
    ctx.fillStyle = '#8a8a86';
    ctx.fillRect(0, 0, w, h);
    bump.fillStyle = '#404040';
    bump.fillRect(0, 0, w, h);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const t = tones[((i + j) % 2 ? 0 : 2) + Math.floor(rand() * 3)] || tones[0];
        ctx.fillStyle = shade(t, (rand() - 0.5) * 0.03);
        ctx.fillRect(i * s + 1, j * s + 1, s - 2, s - 2);
        // faint stone speckle
        for (let k = 0; k < 60; k++) {
          ctx.fillStyle = `rgba(${rand() < 0.5 ? '255,255,255' : '60,60,60'},${rand() * 0.08})`;
          ctx.fillRect(i * s + rand() * s, j * s + rand() * s, 1.5, 1.5);
        }
        bump.fillStyle = '#9a9a9a';
        bump.fillRect(i * s + 1, j * s + 1, s - 2, s - 2);
      }
  }, seed);
}

/** Polished terrazzo / grey stone floor with fine chips (Academic Block gallery walk1_frame_019, hostel corridor summer_hos). */
export function terrazzo(seed = 102, base = '#a9a7a2', tile = 0) {
  return makeTex(256, 256, (ctx, bump, w, h, rand) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    for (let k = 0; k < 2600; k++) {
      const r = rand();
      ctx.fillStyle = r < 0.4 ? 'rgba(255,255,255,0.35)' : r < 0.75 ? 'rgba(40,40,40,0.25)' : 'rgba(150,120,95,0.3)';
      const s = 0.8 + rand() * 2.2;
      ctx.fillRect(rand() * w, rand() * h, s, s);
    }
    if (tile) {
      ctx.strokeStyle = 'rgba(70,70,70,0.45)';
      bump.strokeStyle = '#505050';
      ctx.lineWidth = bump.lineWidth = 1.2;
      for (let i = 0; i <= tile; i++) {
        const p = (i * w) / tile;
        for (const g of [ctx, bump]) { g.beginPath(); g.moveTo(p, 0); g.lineTo(p, h); g.moveTo(0, p); g.lineTo(w, p); g.stroke(); }
      }
    }
  }, seed);
}

/** Cream polished marble with soft veins and a darker border band option (SSE lobby, sse_visit_12). */
export function marble(seed = 103, base = '#e4ddd0', vein = 'rgba(120,105,90,0.22)') {
  return makeTex(512, 512, (ctx, bump, w, h, rand) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    for (let k = 0; k < 400; k++) {
      ctx.fillStyle = `rgba(${rand() < 0.5 ? '255,250,240' : '170,150,130'},${rand() * 0.06})`;
      ctx.beginPath();
      ctx.arc(rand() * w, rand() * h, 6 + rand() * 30, 0, 7);
      ctx.fill();
    }
    ctx.strokeStyle = vein;
    for (let k = 0; k < 14; k++) {
      ctx.lineWidth = 0.6 + rand() * 1.6;
      ctx.beginPath();
      let x = rand() * w, y = rand() * h;
      ctx.moveTo(x, y);
      for (let s = 0; s < 18; s++) { x += (rand() - 0.3) * 40; y += (rand() - 0.5) * 30; ctx.lineTo(x, y); }
      ctx.stroke();
    }
    // 1.2 m slabs (512 px = 2.4 m)
    ctx.strokeStyle = 'rgba(90,80,70,0.35)';
    bump.strokeStyle = '#555';
    ctx.lineWidth = bump.lineWidth = 1.5;
    for (const g of [ctx, bump]) { g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.moveTo(0, 0.5); g.lineTo(w, 0.5); g.moveTo(0.5, 0); g.lineTo(0.5, h); g.stroke(); }
  }, seed);
}

/** Cream stone cladding in 1.2 x 0.6 m panels (SSE columns and walls, reference/campus-notes.md #cec4ba-#deddcd). */
export function stoneCladding(seed = 104) {
  return makeTex(256, 256, (ctx, bump, w, h, rand) => {
    ctx.fillStyle = '#8f8678';
    ctx.fillRect(0, 0, w, h);
    bump.fillStyle = '#3a3a3a';
    bump.fillRect(0, 0, w, h);
    const rows = 4, cols = 2;
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const x = (c * w) / cols + ((r % 2) * w) / cols / 2, y = (r * h) / rows;
        for (const ox of [0, -w]) {
          ctx.fillStyle = shade('#d9d1c3', (rand() - 0.5) * 0.05);
          ctx.fillRect(x + ox + 1.5, y + 1.5, w / cols - 3, h / rows - 3);
          bump.fillStyle = '#a0a0a0';
          bump.fillRect(x + ox + 1.5, y + 1.5, w / cols - 3, h / rows - 3);
        }
      }
    for (let k = 0; k < 900; k++) {
      ctx.fillStyle = `rgba(${rand() < 0.5 ? '255,255,250' : '120,105,85'},${rand() * 0.12})`;
      ctx.fillRect(rand() * w, rand() * h, 1.5, 1.5);
    }
  }, seed);
}

/** Wood: light oak for the PDC counters (pdc_ar24_gas_01) or dark sheesham-red for library shelves (library_ar24_01). 256 px = 1.2 m. */
export function wood(seed = 105, base = '#c89a62', { planks = 6, dark = 0.12 } = {}) {
  return makeTex(256, 256, (ctx, bump, w, h, rand) => {
    const ph = h / planks;
    for (let p = 0; p < planks; p++) {
      ctx.fillStyle = shade(base, (rand() - 0.5) * 0.06);
      ctx.fillRect(0, p * ph, w, ph);
      for (let k = 0; k < 26; k++) {
        ctx.strokeStyle = `rgba(60,30,10,${rand() * dark})`;
        ctx.lineWidth = 0.5 + rand() * 1.5;
        ctx.beginPath();
        const y = p * ph + rand() * ph;
        ctx.moveTo(0, y);
        for (let x = 0; x <= w; x += 32) ctx.lineTo(x, y + Math.sin(x * 0.03 + k) * 2 * rand());
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(40,20,5,0.35)';
      ctx.fillRect(0, p * ph, w, 1);
      bump.fillStyle = '#505050';
      bump.fillRect(0, p * ph, w, 1.5);
    }
  }, seed);
}

/** Loop-pile carpet tile (library grey, lecture-room blue): 256 px = 2 m of 50 cm tiles. */
export function carpet(seed = 106, base = '#7d8086', { tiles = 4, fleck = 0.12 } = {}) {
  return makeTex(256, 256, (ctx, bump, w, h, rand) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    const s = w / tiles;
    for (let i = 0; i < tiles; i++)
      for (let j = 0; j < tiles; j++) {
        ctx.fillStyle = shade(base, (rand() - 0.5) * 0.04);
        ctx.fillRect(i * s, j * s, s, s);
      }
    for (let k = 0; k < 9000; k++) {
      ctx.fillStyle = `rgba(${rand() < 0.5 ? '255,255,255' : '0,0,0'},${rand() * fleck})`;
      ctx.fillRect(rand() * w, rand() * h, 1, 1);
      bump.fillStyle = `rgb(${110 + rand() * 50 | 0},0,0)`;
      bump.fillRect(rand() * w, rand() * h, 1, 1);
    }
  }, seed);
}

/**
 * Masjid prayer carpet: wall-to-wall rows (saff) in deep red with a green border and a pointed
 * prayer-arch motif per place, one row every 1.2 m (common in Pakistani mosques; LUMS masjid
 * interior not photographed, so this is a guess). 512 px = 2.4 m across (four places) x 2.4 m (two rows).
 */
export function prayerCarpet(seed = 107) {
  return makeTex(512, 512, (ctx, bump, w, h, rand) => {
    ctx.fillStyle = '#7d1a1f';
    ctx.fillRect(0, 0, w, h);
    const pw = w / 4, rh = h / 2;
    for (let r = 0; r < 2; r++)
      for (let c = 0; c < 4; c++) {
        const x = c * pw, y = r * rh;
        // place border
        ctx.fillStyle = '#1f4d3a';
        ctx.fillRect(x + 4, y + 4, pw - 8, rh - 8);
        ctx.fillStyle = '#8e2027';
        ctx.fillRect(x + 12, y + 12, pw - 24, rh - 24);
        // pointed arch (mihrab motif) at the qibla end (top of each place)
        ctx.fillStyle = '#c99a3a';
        ctx.beginPath();
        ctx.moveTo(x + 24, y + rh - 22);
        ctx.lineTo(x + 24, y + 70);
        ctx.quadraticCurveTo(x + 24, y + 30, x + pw / 2, y + 20);
        ctx.quadraticCurveTo(x + pw - 24, y + 30, x + pw - 24, y + 70);
        ctx.lineTo(x + pw - 24, y + rh - 22);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#9b2a2c';
        ctx.beginPath();
        ctx.moveTo(x + 30, y + rh - 28);
        ctx.lineTo(x + 30, y + 74);
        ctx.quadraticCurveTo(x + 30, y + 38, x + pw / 2, y + 28);
        ctx.quadraticCurveTo(x + pw - 30, y + 38, x + pw - 30, y + 74);
        ctx.lineTo(x + pw - 30, y + rh - 28);
        ctx.closePath();
        ctx.fill();
        // small geometric medallion
        ctx.fillStyle = '#d8b25a';
        ctx.save();
        ctx.translate(x + pw / 2, y + rh * 0.55);
        ctx.rotate(Math.PI / 4);
        ctx.fillRect(-10, -10, 20, 20);
        ctx.restore();
        ctx.fillStyle = '#1f4d3a';
        ctx.fillRect(x + pw / 2 - 5, y + rh * 0.55 - 5, 10, 10);
      }
    for (let k = 0; k < 14000; k++) {
      ctx.fillStyle = `rgba(${rand() < 0.5 ? '255,230,200' : '0,0,0'},${rand() * 0.07})`;
      ctx.fillRect(rand() * w, rand() * h, 1, 1);
      bump.fillStyle = `rgb(${120 + rand() * 40 | 0},0,0)`;
      bump.fillRect(rand() * w, rand() * h, 1, 1);
    }
  }, seed);
}

/** Lay-in ceiling tiles, 600 mm grid (Academic Block lecture room, library). 256 px = 1.2 m. */
export function ceilingTiles(seed = 108) {
  return makeTex(256, 256, (ctx, bump, w, h, rand) => {
    ctx.fillStyle = '#d9d8d2';
    ctx.fillRect(0, 0, w, h);
    bump.fillStyle = '#909090';
    bump.fillRect(0, 0, w, h);
    for (let k = 0; k < 5000; k++) {
      ctx.fillStyle = `rgba(90,90,90,${rand() * 0.12})`;
      ctx.fillRect(rand() * w, rand() * h, 1, 1);
    }
    ctx.fillStyle = '#efefec';
    bump.fillStyle = '#d0d0d0';
    for (const p of [0, w / 2]) { ctx.fillRect(p, 0, 3, h); ctx.fillRect(0, p, w, 3); bump.fillRect(p, 0, 3, h); bump.fillRect(0, p, w, 3); }
  }, seed);
}

/** Exposed brick inside (PDC walls, hostel corridor): the campus brick at its interior scale. */
export const brick = (seed = 109) => brickTexture(seed);
export const plaster = (base = '#e9e6df', seed = 110) => plasterTexture(base, seed);

/** Glazed teal tiles in a vertical stack (PDC counter columns, pdc_ar24_gas_05). 256 px = 1.2 m. */
export function tealTiles(seed = 111) {
  return makeTex(256, 256, (ctx, bump, w, h, rand) => {
    ctx.fillStyle = '#20302d';
    ctx.fillRect(0, 0, w, h);
    bump.fillStyle = '#404040';
    bump.fillRect(0, 0, w, h);
    const cw = w / 8, ch = h / 3;
    for (let c = 0; c < 8; c++)
      for (let r = 0; r < 3; r++) {
        const g = ctx.createLinearGradient(c * cw, 0, c * cw + cw, 0);
        const t = shade('#1f6a63', (rand() - 0.5) * 0.12);
        g.addColorStop(0, shade(t, 0.06));
        g.addColorStop(0.5, t);
        g.addColorStop(1, shade(t, -0.05));
        ctx.fillStyle = g;
        ctx.fillRect(c * cw + 1, r * ch + 1, cw - 2, ch - 2);
        bump.fillStyle = '#a8a8a8';
        bump.fillRect(c * cw + 1, r * ch + 1, cw - 2, ch - 2);
      }
  }, seed);
}

/** Book spines on shelves: four shelves per texture, 256 px wide = 1 m of shelf (library_ar24_01). */
export function bookSpines(seed = 112) {
  return makeTex(512, 512, (ctx, bump, w, h, rand) => {
    ctx.fillStyle = '#1b120c';
    ctx.fillRect(0, 0, w, h);
    bump.fillStyle = '#202020';
    bump.fillRect(0, 0, w, h);
    const cols = ['#7c1d1d', '#1d3a6b', '#2f5a2f', '#d9c48a', '#5a2a5a', '#c76a1d', '#2a2a2a', '#e8e2d0', '#8a6a3a', '#1f5f6a', '#a32a2a', '#3a3a6a', '#d0a040', '#5a7a8a'];
    const shelves = 4, sh = h / shelves;
    for (let s = 0; s < shelves; s++) {
      let x = 2;
      const y1 = (s + 1) * sh - 6;
      while (x < w - 4) {
        const bw = 6 + rand() * 12, bh = sh * (0.62 + rand() * 0.3);
        if (rand() < 0.04) { x += 10 + rand() * 20; continue; } // a gap
        const c = cols[Math.floor(rand() * cols.length)];
        ctx.fillStyle = shade(c, (rand() - 0.5) * 0.1);
        ctx.fillRect(x, y1 - bh, bw - 1, bh);
        // band, title block and the pink library label at the foot (library_ar24_01)
        ctx.fillStyle = `rgba(255,240,200,${0.3 + rand() * 0.4})`;
        ctx.fillRect(x + 1, y1 - bh * 0.8, bw - 3, 2);
        if (rand() < 0.6) { ctx.fillStyle = 'rgba(240,220,170,0.55)'; ctx.fillRect(x + 2, y1 - bh * 0.62, bw - 5, bh * 0.25); }
        if (rand() < 0.5) { ctx.fillStyle = '#f08fc0'; ctx.fillRect(x + 1, y1 - 16, bw - 3, 8); }
        bump.fillStyle = `rgb(${150 + rand() * 60 | 0},0,0)`;
        bump.fillRect(x, y1 - bh, bw - 1, bh);
        x += bw;
      }
      // the shelf board
      ctx.fillStyle = '#5a2414';
      ctx.fillRect(0, y1, w, 6);
      bump.fillStyle = '#e0e0e0';
      bump.fillRect(0, y1, w, 6);
    }
  }, seed);
}

/** Upholstery: plain woven fabric (blue library chairs, PDC tub chairs, lecture seats). 128 px = 0.5 m. */
export function fabric(seed = 113, base = '#2f7fb0') {
  return makeTex(128, 128, (ctx, bump, w, h, rand) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 2) {
      ctx.fillStyle = `rgba(0,0,0,${0.05 + rand() * 0.05})`;
      ctx.fillRect(0, y, w, 1);
    }
    for (let x = 0; x < w; x += 2) {
      ctx.fillStyle = `rgba(255,255,255,${rand() * 0.04})`;
      ctx.fillRect(x, 0, 1, h);
    }
    for (let k = 0; k < 1200; k++) { bump.fillStyle = `rgb(${110 + rand() * 40 | 0},0,0)`; bump.fillRect(rand() * w, rand() * h, 1, 1); }
  }, seed);
}

/** Waffle-slab concrete soffit (Academic Block gallery ceiling, walk1_frame_019). 256 px = 1.6 m, one coffer. */
export function coffer(seed = 114) {
  return makeTex(256, 256, (ctx, bump, w, h, rand) => {
    ctx.fillStyle = '#b8b5ad';
    ctx.fillRect(0, 0, w, h);
    for (let k = 0; k < 4000; k++) { ctx.fillStyle = `rgba(${rand() < 0.5 ? '255,255,255' : '60,60,60'},${rand() * 0.08})`; ctx.fillRect(rand() * w, rand() * h, 1.5, 1.5); }
    const m = 34;
    const g = ctx.createLinearGradient(0, m, 0, h - m);
    g.addColorStop(0, '#9d9a93');
    g.addColorStop(0.5, '#c4c1b9');
    g.addColorStop(1, '#a6a39c');
    ctx.fillStyle = g;
    ctx.fillRect(m, m, w - 2 * m, h - 2 * m);
    bump.fillStyle = '#d8d8d8';
    bump.fillRect(0, 0, w, h);
    bump.fillStyle = '#404040';
    bump.fillRect(m, m, w - 2 * m, h - 2 * m);
  }, seed);
}

// ------------------------------------------------------------------ views, signs, posters

/** Daylight seen through a window: bright hazy sky over sunlit trees and a brick block. Unlit. */
export function windowView(seed = 120, { brickBand = true } = {}) {
  const rand = rng(seed);
  return canvasTexture(256, 256, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#dfe9f2');
    g.addColorStop(0.55, '#f4f1e6');
    g.addColorStop(1, '#c9d3b0');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    if (brickBand) { ctx.fillStyle = 'rgba(178,104,72,0.55)'; ctx.fillRect(w * 0.55, h * 0.35, w * 0.45, h * 0.35); }
    for (let k = 0; k < 70; k++) {
      ctx.fillStyle = `rgba(${90 + rand() * 50 | 0},${120 + rand() * 50 | 0},${60 + rand() * 30 | 0},${0.35 + rand() * 0.4})`;
      ctx.beginPath();
      ctx.arc(rand() * w, h * (0.45 + rand() * 0.45), 8 + rand() * 26, 0, 7);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,250,0.25)';
    ctx.fillRect(0, 0, w, h);
  });
}

/** A menu board / TV for a food counter: an original stall name and a short price list. */
export function menuBoard(name, items, { bg = '#14181c', accent = '#f2b33d' } = {}) {
  return canvasTexture(512, 256, (ctx, w, h) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, accent);
    g.addColorStop(1, shade(accent, -0.15));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, 62);
    ctx.fillStyle = '#111';
    ctx.font = 'bold 40px Arial, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText(name, 20, 33);
    ctx.font = '24px Arial, sans-serif';
    items.forEach(([item, price], i) => {
      const y = 92 + i * 34;
      ctx.fillStyle = '#f2efe6';
      ctx.fillText(item, 24, y);
      ctx.fillStyle = accent;
      ctx.textAlign = 'right';
      ctx.fillText(`Rs ${price}`, w - 24, y);
      ctx.textAlign = 'left';
    });
  });
}

/** Cork notice board with original flyers. */
export function noticeBoard(seed = 130, flyers = []) {
  const rand = rng(seed);
  return canvasTexture(512, 320, (ctx, w, h) => {
    ctx.fillStyle = '#6d4a2c';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#b98b5a';
    ctx.fillRect(10, 10, w - 20, h - 20);
    for (let k = 0; k < 3000; k++) { ctx.fillStyle = `rgba(80,50,20,${rand() * 0.25})`; ctx.fillRect(rand() * w, rand() * h, 1.5, 1.5); }
    const cols = ['#f6f1e4', '#ffe066', '#9fd3f2', '#f7a8b8', '#bfe3a1', '#ffffff', '#f4c48a'];
    flyers.forEach((f, i) => {
      const fw = 104 + rand() * 40, fh = 120 + rand() * 40;
      const x = 22 + (i % 4) * 120 + rand() * 10, y = 22 + Math.floor(i / 4) * 145 + rand() * 8;
      ctx.save();
      ctx.translate(x + fw / 2, y + fh / 2);
      ctx.rotate((rand() - 0.5) * 0.12);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(-fw / 2 + 3, -fh / 2 + 3, fw, fh);
      ctx.fillStyle = cols[i % cols.length];
      ctx.fillRect(-fw / 2, -fh / 2, fw, fh);
      ctx.fillStyle = '#1a1a1a';
      ctx.font = 'bold 15px Arial, sans-serif';
      ctx.textAlign = 'center';
      const words = f.split(' ');
      let line = '', ly = -fh / 2 + 22;
      for (const wd of words) {
        if (ctx.measureText(`${line} ${wd}`).width > fw - 14) { ctx.fillText(line, 0, ly); line = wd; ly += 18; } else line = line ? `${line} ${wd}` : wd;
      }
      ctx.fillText(line, 0, ly);
      ctx.font = '10px Arial, sans-serif';
      for (let l = 0; l < 4; l++) { ctx.fillStyle = 'rgba(30,30,30,0.45)'; ctx.fillRect(-fw / 2 + 10, ly + 14 + l * 9, fw - 20 - rand() * 30, 3); }
      ctx.fillStyle = '#c0392b';
      ctx.beginPath();
      ctx.arc(0, -fh / 2 + 6, 4, 0, 7);
      ctx.fill();
      ctx.restore();
    });
  });
}

/** Original poster art for the hostel room. kind: 'cricket' | 'lahore' | 'mountains' | 'code'. */
export function poster(kind) {
  return canvasTexture(256, 360, (ctx, w, h) => {
    if (kind === 'cricket') {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#0d3b2a');
      g.addColorStop(1, '#1d6b43');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#f4f1e6';
      ctx.font = 'bold 54px Impact, Arial Black, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('SIXER', w / 2, 70);
      ctx.save();
      ctx.translate(w / 2, h * 0.6);
      ctx.rotate(-0.6);
      ctx.fillStyle = '#e3c58b';
      ctx.fillRect(-18, -110, 36, 170);
      ctx.fillStyle = '#3a2a1a';
      ctx.fillRect(-7, 60, 14, 60);
      ctx.restore();
      ctx.fillStyle = '#c0392b';
      ctx.beginPath();
      ctx.arc(w * 0.72, h * 0.34, 16, 0, 7);
      ctx.fill();
      ctx.strokeStyle = '#f4f1e6';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(w * 0.72, h * 0.34, 16, -0.6, 1.2);
      ctx.stroke();
      ctx.font = 'bold 16px Arial, sans-serif';
      ctx.fillText('INTER-HOSTEL CUP · M5', w / 2, h - 24);
    } else if (kind === 'lahore') {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#1a0b33');
      g.addColorStop(0.55, '#c2367a');
      g.addColorStop(1, '#f6a04d');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ffd36b';
      ctx.beginPath();
      ctx.arc(w / 2, h * 0.58, 60, 0, 7);
      ctx.fill();
      ctx.fillStyle = '#1a0b33';
      // an original skyline: domes, a minaret, a tower
      ctx.fillRect(0, h * 0.7, w, h * 0.3);
      ctx.beginPath();
      ctx.arc(70, h * 0.7, 30, Math.PI, 0);
      ctx.arc(170, h * 0.7, 22, Math.PI, 0);
      ctx.fill();
      ctx.fillRect(118, h * 0.42, 12, h * 0.3);
      ctx.fillRect(210, h * 0.55, 26, h * 0.2);
      ctx.fillStyle = '#ffd36b';
      ctx.font = 'bold 34px Arial Black, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('LAHORE', w / 2, 56);
      ctx.font = 'bold 22px Arial, sans-serif';
      ctx.fillText('NIGHTS', w / 2, 86);
    } else if (kind === 'mountains') {
      ctx.fillStyle = '#e9e4d8';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#e0763c';
      ctx.beginPath();
      ctx.arc(w * 0.68, h * 0.3, 30, 0, 7);
      ctx.fill();
      const layers = ['#9fb3b8', '#5f7f88', '#2f4b55'];
      layers.forEach((c, i) => {
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let x = 0; x <= w; x += 32) ctx.lineTo(x, h * (0.45 + i * 0.12) + Math.sin(x * 0.04 + i * 2) * 30);
        ctx.lineTo(w, h);
        ctx.fill();
      });
      ctx.fillStyle = '#2f4b55';
      ctx.font = 'bold 20px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText('NORTH, ONE DAY', w / 2, h - 20);
    } else {
      ctx.fillStyle = '#111417';
      ctx.fillRect(0, 0, w, h);
      ctx.font = '17px Courier New, monospace';
      const lines = ['while (alive) {', '  eat();', '  sleep(4);', '  code();', '  chai++;', '}', '', '// deadline: 11:59', '// it compiles.', '// ship it.'];
      lines.forEach((l, i) => { ctx.fillStyle = i < 6 ? '#7ee787' : '#6e7681'; ctx.fillText(l, 18, 42 + i * 28); });
    }
  });
}

/**
 * An original geometric panel (eight-point star lattice) in blue and white tile, standing in for the
 * calligraphy panels over LUMS doorways (academic-block_01, sse_visit_12) without copying any text.
 */
export function starPanel(seed = 140, { bg = '#1d3f73', line = '#e8e2d0' } = {}) {
  return canvasTexture(512, 256, (ctx, w, h) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = line;
    ctx.lineWidth = 3;
    const s = 64;
    for (let y = s / 2; y < h; y += s)
      for (let x = s / 2; x < w; x += s) {
        ctx.beginPath();
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2, r = k % 2 ? s * 0.22 : s * 0.42;
          const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
          k ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
      }
    ctx.strokeStyle = '#c9a54a';
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, w - 12, h - 12);
  });
}

/** A small sign: text on a plain board (room plates, toilet signs, desk labels). */
export function sign(text, { w = 256, h = 64, bg = '#1e2227', fg = '#f2f0ea', font = 'bold 30px Arial, sans-serif', sub = '' } = {}) {
  return canvasTexture(w, h, (ctx) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = fg;
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, sub ? h * 0.38 : h / 2);
    if (sub) { ctx.font = `${Math.round(h * 0.2)}px Arial, sans-serif`; ctx.globalAlpha = 0.8; ctx.fillText(sub, w / 2, h * 0.72); }
  });
}

/** Whiteboard / chalkboard with a few original marks. */
export function board(kind = 'white', seed = 150) {
  const rand = rng(seed);
  return canvasTexture(512, 256, (ctx, w, h) => {
    ctx.fillStyle = kind === 'white' ? '#f1f2ef' : '#2c4a3a';
    ctx.fillRect(0, 0, w, h);
    const ink = kind === 'white' ? ['#1d3f8a', '#1a1a1a', '#b02a2a'] : ['#e8e8e0', '#f2e6a0'];
    ctx.lineWidth = 2.5;
    for (let l = 0; l < 6; l++) {
      ctx.strokeStyle = ink[l % ink.length];
      ctx.globalAlpha = kind === 'white' ? 0.75 : 0.6;
      ctx.beginPath();
      let x = 30 + rand() * 20;
      const y = 40 + l * 34;
      ctx.moveTo(x, y);
      const end = 120 + rand() * 300;
      while (x < end) { x += 6 + rand() * 10; ctx.lineTo(x, y + (rand() - 0.5) * 8); }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.font = kind === 'white' ? 'italic 22px Georgia, serif' : '22px Georgia, serif';
    ctx.fillStyle = ink[0];
    ctx.fillText(kind === 'white' ? 'E[X] = Σ x·p(x)' : 'dy/dx = ky  →  y = Ce^(kx)', w * 0.52, h * 0.82);
  });
}
