// Story interface: letterbox and captions for cutscenes, subtitles (shared with phone calls), the
// hold-to-skip ring, the phone, the mission status box, and the retry prompt. Plain DOM; the styles
// are injected once (they live with the story so the rest of the UI does not need to know about it).
import { SPEAKERS } from './script/index.js';

const CSS = `
.st-cine { position: fixed; inset: 0; pointer-events: none; z-index: 60; }
.st-cine .bar { position: absolute; left: 0; right: 0; height: 11.5vh; background: #000; transform: scaleY(0); transition: transform .7s cubic-bezier(.3,.1,.2,1); }
.st-cine .bar.t { top: 0; transform-origin: top; } .st-cine .bar.b { bottom: 0; transform-origin: bottom; }
.st-cine.on .bar { transform: scaleY(1); }
.st-cine .cap { position: absolute; left: 6vw; bottom: calc(11.5vh + 30px); font: 600 15px var(--body); letter-spacing: 4px; text-transform: uppercase; color: #f4f1ea; text-shadow: 0 2px 3px #000; opacity: 0; transition: opacity .9s; }
.st-cine .cap.on { opacity: .92; }
.st-cine .cap.big { left: 0; right: 0; bottom: auto; top: 42vh; text-align: center; font: 400 clamp(44px, 7vw, 92px) var(--display); letter-spacing: 3px; text-transform: none; text-shadow: 0 5px 0 #000; color: var(--gold); }
.st-cine .skip { position: absolute; right: 4vw; bottom: calc(11.5vh + 26px); display: flex; align-items: center; gap: 10px; font: 700 13px var(--body); letter-spacing: 1px; color: #f4f1ea; opacity: 0; transition: opacity .4s; text-shadow: 0 1px 2px #000; }
.st-cine.on .skip.show { opacity: .85; }
.st-cine .skip svg { width: 26px; height: 26px; transform: rotate(-90deg); }
.st-cine .skip circle { fill: none; stroke-width: 3; }
.st-cine .skip .bg { stroke: rgba(255,255,255,.25); } .st-cine .skip .fg { stroke: #fff; stroke-dasharray: 69.1; stroke-dashoffset: 69.1; }
.st-sub { position: fixed; left: 50%; bottom: calc(11.5vh + 64px); transform: translateX(-50%); max-width: min(980px, 86vw); text-align: center; z-index: 61; pointer-events: none;
  font: 600 clamp(17px, 1.6vw, 23px)/1.35 var(--body); color: #f4f1ea; text-shadow: 0 2px 2px #000, 0 0 10px rgba(0,0,0,.8); opacity: 0; transition: opacity .18s; }
.st-sub.on { opacity: 1; }
.st-sub.play { bottom: 150px; }
.st-sub b { font-weight: 800; margin-right: .35em; }
.st-phone { position: fixed; right: 34px; bottom: 120px; width: 230px; z-index: 55; pointer-events: none; transform: translateY(30px); opacity: 0; transition: transform .35s, opacity .35s; }
.st-phone.on { transform: none; opacity: 1; }
.st-phone .body { background: linear-gradient(#17181c, #0d0e10); border: 2px solid #2b2d33; border-radius: 26px; padding: 22px 16px 18px; box-shadow: 0 10px 30px rgba(0,0,0,.6); text-align: center; color: #f4f1ea; font-family: var(--body); }
.st-phone .av { width: 64px; height: 64px; border-radius: 50%; margin: 0 auto 10px; display: grid; place-content: center; font: 400 32px var(--display); color: #111; }
.st-phone .nm { font: 700 17px var(--body); }
.st-phone .stt { font-size: 12px; opacity: .7; margin-top: 3px; letter-spacing: 1px; text-transform: uppercase; }
.st-phone.ring .av { animation: stRing .9s infinite; }
.st-phone .msg { margin-top: 12px; text-align: left; background: #2a2c33; border-radius: 12px 12px 12px 3px; padding: 9px 11px; font-size: 14px; line-height: 1.35; }
@keyframes stRing { 0%,100% { transform: scale(1); } 50% { transform: scale(1.08) rotate(-4deg); } }
.st-retry { position: fixed; inset: 0; display: grid; place-content: center; text-align: center; z-index: 62; pointer-events: none; background: radial-gradient(ellipse at center, rgba(0,0,0,.6) 0%, rgba(0,0,0,0) 65%); }
.st-retry .t { font: 400 clamp(56px, 9vw, 110px) var(--display); color: var(--red); letter-spacing: 3px; text-shadow: 0 5px 0 #000; }
.st-retry .s { font: 700 18px var(--body); letter-spacing: 2px; text-transform: uppercase; color: #f4f1ea; text-shadow: 0 2px 2px #000; }
.st-retry .k { margin-top: 26px; display: flex; gap: 26px; justify-content: center; font: 700 15px var(--body); color: #f4f1ea; }
.st-hud .bar2 { display: block; height: 8px; background: rgba(255,255,255,.15); min-width: 120px; }
.st-hud .bar2 b { display: block; height: 100%; background: var(--gold); transition: width .2s; }
.st-title { position: fixed; inset: 0; display: grid; place-content: center; text-align: center; z-index: 61; pointer-events: none; opacity: 0; transition: opacity .6s; }
.st-title.on { opacity: 1; }
.st-title .t { font: 400 clamp(50px, 8vw, 100px) var(--display); letter-spacing: 3px; text-shadow: 0 5px 0 #000; }
.st-title .s { font: 700 16px var(--body); letter-spacing: 3px; text-transform: uppercase; text-shadow: 0 2px 2px #000; opacity: .9; }
.st-menu .arc { margin: 14px 0 6px; font: 600 15px var(--head); letter-spacing: 2px; text-transform: uppercase; }
.st-menu .ms { display: grid; grid-template-columns: 34px 1fr auto; gap: 10px; align-items: center; padding: 8px 10px; background: rgba(255,255,255,.04); margin-bottom: 4px; }
.st-menu .ms .lt { width: 28px; height: 28px; border-radius: 50%; display: grid; place-content: center; font: 400 17px var(--display); color: #111; }
.st-menu .ms.locked { opacity: .45; }
.st-menu .ms .d { font-size: 13px; opacity: .75; }
.st-menu .ms button { pointer-events: auto; }
`;

let styled = false;
export function injectStyle() {
  if (styled) return;
  styled = true;
  const s = document.createElement('style');
  s.textContent = CSS;
  document.head.appendChild(s);
}

export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Replace {player} with the third student's current name. */
export function fill(text, game) {
  const name = game?.players?.find((p) => p.def.id === 'player')?.def.name || 'You';
  return String(text).replace(/\{player\}/g, name);
}

export function speakerName(who, game) {
  return fill(SPEAKERS[who]?.name || who, game);
}

export class StoryUI {
  constructor(game) {
    this.game = game;
    injectStyle();
    this.cine = el('div', 'st-cine', '<div class="bar t"></div><div class="bar b"></div><div class="cap"></div><div class="skip"><svg viewBox="0 0 26 26"><circle class="bg" cx="13" cy="13" r="11"/><circle class="fg" cx="13" cy="13" r="11"/></svg><span>Hold <span class="keycap">Space</span> to skip</span></div>');
    this.sub = el('div', 'st-sub');
    this.phone = el('div', 'st-phone', '<div class="body"><div class="av"></div><div class="nm"></div><div class="stt"></div><div class="msgs"></div></div>');
    document.body.append(this.cine, this.sub, this.phone);
    this.cap = this.cine.querySelector('.cap');
    this.skipEl = this.cine.querySelector('.skip');
    this.skipRing = this.cine.querySelector('.fg');
  }

  letterbox(on) {
    this.cine.classList.toggle('on', on);
    if (!on) { this.caption(''); this.skip(0, false); }
  }

  caption(text, big = false) {
    this.cap.classList.remove('on');
    if (!text) return;
    this.cap.textContent = fill(text, this.game);
    this.cap.classList.toggle('big', big);
    void this.cap.offsetWidth;
    this.cap.classList.add('on');
  }

  /** Subtitles: speaker name in their colour, then the line. play: positioned above the HUD. */
  subtitle(who, text, play = false) {
    if (!text) { this.sub.classList.remove('on'); return; }
    const sp = SPEAKERS[who];
    this.sub.classList.toggle('play', play);
    this.sub.innerHTML = `${sp ? `<b style="color:${sp.color}">${esc(speakerName(who, this.game))}:</b>` : ''}${esc(fill(text, this.game))}`;
    this.sub.classList.add('on');
  }

  skip(frac, show = true) {
    this.skipEl.classList.toggle('show', show);
    this.skipRing.style.strokeDashoffset = String(69.1 * (1 - Math.max(0, Math.min(1, frac))));
  }

  /** The phone: state 'ring' | 'call' | 'text' | null (hidden). */
  phoneShow(state, { who = null, name = '', status = '', message = '' } = {}) {
    const P = this.phone;
    if (!state) { P.classList.remove('on', 'ring'); return; }
    const sp = SPEAKERS[who];
    const av = P.querySelector('.av');
    av.style.background = sp?.color || '#9a958c';
    av.textContent = (fill(name || sp?.name || '?', this.game)[0] || '?').toUpperCase();
    P.querySelector('.nm').textContent = fill(name || sp?.name || '', this.game);
    P.querySelector('.stt').textContent = status;
    P.querySelector('.msgs').innerHTML = message ? `<div class="msg">${esc(fill(message, this.game))}</div>` : '';
    P.classList.toggle('ring', state === 'ring');
    P.classList.add('on');
  }

  phoneStatus(text) { this.phone.querySelector('.stt').textContent = text; }

  /** A big title card (mission name at the start). */
  title(t, s, color, ms = 3000) {
    const d = el('div', 'st-title', `<div class="t" style="color:${color || 'var(--gold)'}">${esc(fill(t, this.game))}</div><div class="s">${esc(fill(s || '', this.game))}</div>`);
    document.body.appendChild(d);
    requestAnimationFrame(() => d.classList.add('on'));
    setTimeout(() => { d.classList.remove('on'); setTimeout(() => d.remove(), 700); }, ms);
  }

  /** MISSION FAILED with Retry / Quit. Resolves 'retry' or 'quit'. */
  retry(reason) {
    return new Promise((resolve) => {
      const d = el('div', 'st-retry', `<div class="t">MISSION FAILED</div><div class="s">${esc(fill(reason || '', this.game))}</div>
        <div class="k"><span><span class="keycap">Enter</span> Retry</span><span><span class="keycap">Backspace</span> Quit</span></div>`);
      document.body.appendChild(d);
      const done = (r) => { removeEventListener('keydown', key, true); d.remove(); resolve(r); };
      const key = (e) => {
        if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'KeyY') { e.preventDefault(); e.stopPropagation(); done('retry'); }
        else if (e.code === 'Backspace' || e.code === 'KeyN') { e.preventDefault(); e.stopPropagation(); done('quit'); }
      };
      // a short beat before keys count, so a key held from play does not pick for you
      setTimeout(() => addEventListener('keydown', key, true), 700);
      this.retryEl = { done };
    });
  }

  dispose() {
    this.cine.remove();
    this.sub.remove();
    this.phone.remove();
  }
}

function el(tag, cls, html = '') {
  const d = document.createElement(tag);
  d.className = cls;
  d.innerHTML = html;
  return d;
}
