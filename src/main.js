// GTA LUMS: entry point. Shows the legal splash and loading screen, sets up the renderer, loads the
// campus, and hands over to the Game (whose title flow is src/ui/startup.js).
import * as THREE from 'three';
import { Startup } from './ui/startup.js';
import { loadWorld } from './world/world.js';
import { Atmosphere } from './world/sky.js';
import { setAnisotropy } from './core/textures.js';
import { Game } from './game/game.js';
import { loadSettings } from './ui/settings.js';
import { QUALITY } from './core/chunks.js';

const startup = new Startup();
startup.boot();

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

const progress = (p, text) => startup.progress(p, text);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

progress(0.05, 'Fetching the campus');
const world = await loadWorld(scene, renderer, progress, Q);
progress(0.9, 'Waking everyone up');
const game = new Game({ renderer, scene, camera, atmosphere, world, settings, quality: Q, startup });
await game.init();
game.start(); // the startup takes it from here: press any key, main menu, intro
window.__lums = game; // for scripted testing and the console
if (new URLSearchParams(location.search).has('debug')) window.THREE = THREE; // console access for contributors
