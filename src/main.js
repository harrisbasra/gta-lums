// GTA LUMS: entry point. Sets up the renderer, loads the campus, and hands over to the Game.
import * as THREE from 'three';
import { loadWorld } from './world/world.js';
import { Atmosphere } from './world/sky.js';
import { setAnisotropy } from './core/textures.js';
import { Game } from './game/game.js';
import { loadSettings } from './ui/settings.js';
import { QUALITY } from './core/chunks.js';

const settings = loadSettings();
const Q = QUALITY[settings.quality] || QUALITY.medium;
window.__lumsQuality = QUALITY[settings.quality] ? settings.quality : 'medium';
// MSAA is expensive at high resolutions; low quality relies on the reduced pixel ratio instead
const renderer = new THREE.WebGLRenderer({ antialias: settings.quality !== 'low', powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, Q.pixelRatio));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = Q.shadowMap > 0;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.getElementById('game').appendChild(renderer.domElement);
setAnisotropy(Math.min(8, renderer.capabilities.getMaxAnisotropy()));

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, Q.draw + 60);
const atmosphere = new Atmosphere(scene, renderer, Q);

const bar = document.querySelector('#loading .bar i');
const label = document.querySelector('#loading .label');
const progress = (p, text) => {
  bar.style.width = `${Math.round(p * 100)}%`;
  if (text) label.textContent = text;
};

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

progress(0.05, 'Fetching the campus');
const world = await loadWorld(scene, renderer, progress, Q);
progress(0.9, 'Waking everyone up');
const game = new Game({ renderer, scene, camera, atmosphere, world, settings, quality: Q });
await game.init();
progress(1, 'Ready');
document.getElementById('loading').classList.add('done');
game.start();
window.__lums = game; // for scripted testing and the console
