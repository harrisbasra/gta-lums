// GTA LUMS: entry point. Sets up the renderer, loads the campus, and hands over to the Game.
import * as THREE from 'three';
import { loadWorld } from './world/world.js';
import { Atmosphere } from './world/sky.js';
import { setAnisotropy } from './core/textures.js';
import { Game } from './game/game.js';
import { loadSettings } from './ui/settings.js';

const settings = loadSettings();
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, settings.quality === 'low' ? 1 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = settings.quality !== 'low';
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.getElementById('game').appendChild(renderer.domElement);
setAnisotropy(Math.min(8, renderer.capabilities.getMaxAnisotropy()));

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 4000);
const atmosphere = new Atmosphere(scene, renderer);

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
const world = await loadWorld(scene, renderer, progress);
progress(0.9, 'Waking everyone up');
const game = new Game({ renderer, scene, camera, atmosphere, world, settings });
await game.init();
progress(1, 'Ready');
document.getElementById('loading').classList.add('done');
game.start();
window.__lums = game; // for scripted testing and the console
