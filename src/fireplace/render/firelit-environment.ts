import * as THREE from "three";

/**
 * Reflection environment of a dark room lit by its own fire: dim warm walls,
 * a bright opening low on one side, and a glowing hearth floor. Metals and
 * glass reflect this instead of a neutral studio.
 */
export function createFirelitEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const scene = new THREE.Scene();
  const emissive = (r: number, g: number, b: number, strength: number) =>
    new THREE.MeshBasicMaterial({ color: new THREE.Color(r * strength, g * strength, b * strength), side: THREE.BackSide });
  const room = new THREE.Mesh(new THREE.BoxGeometry(8, 4, 8), emissive(0.5, 0.33, 0.22, 0.05));
  room.position.y = 1.6;
  scene.add(room);
  const opening = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.9), new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 3.6, 1.0) }));
  opening.position.set(0, 0.75, -3.9);
  scene.add(opening);
  const hearthGlow = new THREE.Mesh(new THREE.PlaneGeometry(3, 2.5), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 0.2, 0.07) }));
  hearthGlow.rotation.x = -Math.PI / 2;
  hearthGlow.position.set(0, -0.38, -2.4);
  scene.add(hearthGlow);
  const generator = new THREE.PMREMGenerator(renderer);
  const texture = generator.fromScene(scene, 0.02).texture;
  generator.dispose();
  return texture;
}
