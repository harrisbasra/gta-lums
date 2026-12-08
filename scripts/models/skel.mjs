import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import * as THREE from 'three';
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
export const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
export function nodeTree(doc) {
  const map = new Map(), root = new THREE.Group();
  const mk = (n) => { const o = new THREE.Bone(); o.name = n.getName(); o.position.fromArray(n.getTranslation()); o.quaternion.fromArray(n.getRotation()); o.scale.fromArray(n.getScale()); map.set(o.name, o); for (const c of n.listChildren()) o.add(mk(c)); return o; };
  for (const n of doc.getRoot().getDefaultScene().listChildren()) root.add(mk(n));
  root.updateMatrixWorld(true);
  return { root, map };
}
