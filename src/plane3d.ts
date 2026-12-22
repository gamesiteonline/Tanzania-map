import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export interface PlaneState {
  /** Flight altitude in metres. */
  alt: number;
  /** Bank angle in degrees, + = right bank. */
  bank: number;
  /** Nose attitude in degrees, + = nose up. */
  pitch: number;
  /** Speed in m/s (drives prop speed and bob). */
  speed: number;
}

export interface Plane3D {
  ready: () => boolean;
  update: (state: PlaneState, dt: number) => void;
  setVisible: (visible: boolean) => void;
  dispose: () => void;
}

/**
 * Orientation trim — the GLB's nose is +z, and the overlay camera looks
 * along +z, so no yaw is needed: the nose must point away from the camera,
 * in the direction of travel.
 */
const YAW_OFFSET = 0;
const PITCH_OFFSET = 0;
const ROLL_OFFSET = 0;

/**
 * Transparent three.js overlay that renders a little tourist plane
 * (GLB model) chasing the MapLibre camera. The overlay camera is fixed
 * behind/above the model, so the plane always reads as "flying away".
 */
export function createPlane3D(container: HTMLElement, modelUrl: string): Plane3D {
  const width = Math.max(240, Math.min(560, container.clientWidth || 420));
  const height = width;

  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height, false);
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.style.display = 'block';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 120);
  camera.position.set(0, 3.1, -9.5);
  camera.lookAt(0, 0.4, 0.8);

  scene.add(new THREE.HemisphereLight(0xdfeaf5, 0x8a7a60, 1.15));
  const sun = new THREE.DirectionalLight(0xfff2dd, 1.5);
  sun.position.set(-6, 10, -4);
  scene.add(sun);
  const rim = new THREE.DirectionalLight(0xbfd8ea, 0.5);
  rim.position.set(5, 2, 8);
  scene.add(rim);

  // pivot → attitude (pitch/roll) → model (yaw trim + scale)
  const pivot = new THREE.Group();
  const attitude = new THREE.Group();
  const holder = new THREE.Group();
  pivot.add(attitude);
  attitude.add(holder);
  scene.add(pivot);

  let prop: THREE.Object3D | null = null;
  let loaded = false;
  let visible = false;
  let baseScale = 1;
  let scaleNow = 1;
  let bobPhase = 0;
  let lastW = 0;
  let lastH = 0;

  new GLTFLoader().load(
    modelUrl,
    (gltf) => {
      const model = gltf.scene;
      // Normalise: measure bounds, centre, and scale so wingspan ≈ 4 units.
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      const centre = box.getCenter(new THREE.Vector3());
      model.position.sub(centre);
      const span = Math.max(size.x, size.z, 0.001);
      holder.add(model);
      baseScale = 4 / span;
      holder.scale.setScalar(baseScale);
      model.rotation.y = YAW_OFFSET;
      model.rotation.x = PITCH_OFFSET;
      model.rotation.z = ROLL_OFFSET;
      prop = model.getObjectByName('propeller') ?? null;
      loaded = true;
    },
    undefined,
    () => {
      // Load failed — caller falls back to the DOM sprite.
      loaded = false;
    },
  );

  function update(state: PlaneState, dt: number) {
    if (!visible) return;
    // Container starts display:none — resize once it has real dimensions.
    const cw = container.clientWidth;
    const ch = container.clientHeight;
    if (cw > 0 && (cw !== lastW || ch !== lastH)) {
      lastW = cw;
      lastH = ch;
      renderer.setSize(cw, ch, false);
      camera.aspect = cw / Math.max(1, ch);
      camera.updateProjectionMatrix();
    }
    if (loaded) {
      // Apparent size shrinks with altitude (keeps it visible in cruise).
      const target = THREE.MathUtils.clamp(1500 / Math.max(state.alt, 120), 0.10, 2.2);
      scaleNow += (target - scaleNow) * Math.min(1, dt * 4);
      holder.scale.setScalar(baseScale * scaleNow);
      attitude.rotation.z = THREE.MathUtils.degToRad(-state.bank);
      attitude.rotation.x = THREE.MathUtils.degToRad(-state.pitch * 0.7);
      bobPhase += dt * (1.2 + state.speed / 90);
      pivot.position.y = Math.sin(bobPhase) * 0.10;
      if (prop) prop.rotation.z += dt * (18 + state.speed * 0.25);
    }
    renderer.render(scene, camera);
  }

  function setVisible(v: boolean) {
    visible = v;
    container.style.display = v ? 'block' : 'none';
    if (!v) renderer.clear();
  }

  function dispose() {
    renderer.dispose();
    if (renderer.domElement.parentElement === container) {
      container.removeChild(renderer.domElement);
    }
  }

  return {
    ready: () => loaded,
    update,
    setVisible,
    dispose,
  };
}
