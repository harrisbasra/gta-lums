// GTA LUMS: entry point. Shows the legal splash and loading screen, sets up the renderer, loads the
// campus, and hands over to the Game (whose title flow is src/ui/startup.js).
import * as THREE from 'three';
import { Startup } from './ui/startup.js';
import { loadWorld } from './world/world.js';
import { Atmosphere } from './world/sky.js';
import { setAnisotropy } from './core/textures.js';
import { setSurfaceAnisotropy } from './world/surface.js';
import { Game } from './game/game.js';
import { loadSettings } from './ui/settings.js';
import { QUALITY } from './core/chunks.js';
import { Post } from './core/post.js';

const startup = new Startup();
startup.boot();

const settings = loadSettings();
const Q = QUALITY[settings.quality] || QUALITY.medium;
window.__lumsQuality = QUALITY[settings.quality] ? settings.quality : 'medium';
// MSAA is expensive at high resolutions; low quality relies on the reduced pixel ratio instead.
// medium: canvas MSAA plus a CSS grade (cheap); high and ultra render through the post chain
// (src/core/post.js), whose scene target carries the MSAA, so the canvas itself needs none.
const renderer = new THREE.WebGLRenderer({ antialias: window.__lumsQuality === 'medium', powerPreference: 'high-performance', stencil: false });
renderer.setPixelRatio(Math.min(devicePixelRatio, Q.pixelRatio));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
// PBR Neutral keeps colours saturated where ACES greys and darkens them (the "depressing" look);
// the grade (or, on low, the renderer) applies it
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = Q.shadowMap > 0;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.getElementById('game').appendChild(renderer.domElement);
setAnisotropy(Math.min(8, renderer.capabilities.getMaxAnisotropy()));
// photo textures on the ground are seen at grazing angles: as much anisotropy as the GPU offers above medium
setSurfaceAnisotropy(Math.min(window.__lumsQuality === 'medium' ? 8 : 16, renderer.capabilities.getMaxAnisotropy()));

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, Q.draw + 60);
const atmosphere = new Atmosphere(scene, renderer, Q);
const post = new Post(renderer, window.__lumsQuality);
post.install(scene, () => atmosphere.night);

const progress = (p, text) => startup.progress(p, text);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

progress(0.05, 'Fetching the campus');
const world = await loadWorld(scene, renderer, progress, Q);
atmosphere.attach(world, settings); // lamps and pools at night, rain, the clock and weather settings
progress(0.9, 'Waking everyone up');
const game = new Game({ renderer, scene, camera, atmosphere, world, settings, quality: Q, startup });
await game.init();
game.start(); // the startup takes it from here: press any key, main menu, intro
game.post = post; // the colour grade (post.enabled toggles it, for A/B checks)
window.__lums = game; // for scripted testing and the console
if (new URLSearchParams(location.search).has('debug')) window.THREE = THREE; // console access for contributors
