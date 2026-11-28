import * as THREE from 'three';
import type { SprayerTextureSet } from './proceduralTextures';

export interface LabEnvironmentRig {
  root: THREE.Group;
  update: (dt: number, elapsed: number, sprayIntensity: number) => void;
  dispose: () => void;
}

export function buildLabEnvironment(
  textures: SprayerTextureSet,
  scene: THREE.Scene
): LabEnvironmentRig {
  const root = new THREE.Group();
  root.name = 'PhysicsLabBench';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // Bright, clean classroom laboratory backdrop matching horizon fog
  const bgCol = new THREE.Color(0xeef4fa);
  scene.background = bgCol;
  scene.fog = new THREE.FogExp2(0xeef4fa, 0.016);

  // 1. Clean Sunlit Physics Lab Bench Tabletop (top surface sits flush at y = 0.0)
  const tableTopMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf7f2ea,
      map: textures.tableTopMap,
      roughness: 0.62,
      metalness: 0.02,
    })
  );

  const tableTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.45,
      metalness: 0.28,
    })
  );

  const tableTop = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(26, 0.42, 13)),
    tableTopMat
  );
  tableTop.position.set(2.5, -0.21, 0);
  tableTop.receiveShadow = true;
  root.add(tableTop);

  // Subtle metallic front lip along lab bench edge
  const tableEdgeTrim = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(26.06, 0.44, 0.14)),
    tableTrimMat
  );
  tableEdgeTrim.position.set(2.5, -0.21, 6.52);
  root.add(tableEdgeTrim);

  // Soft seamless lab floor far below to ground horizon cleanly
  const floorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.92,
      metalness: 0.0,
    })
  );
  const floorPlane = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(180, 180)),
    floorMat
  );
  floorPlane.rotation.x = -Math.PI / 2;
  floorPlane.position.y = -4.5;
  root.add(floorPlane);

  // 2. Grounded Contact Shadow directly under the sprayer bottle base (y = 0.008)
  const shadowMesh = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(3.4, 3.4)),
    trackMat(
      new THREE.MeshBasicMaterial({
        map: textures.contactShadowMap,
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    )
  );
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.set(0, 0.008, 0);
  root.add(shadowMesh);

  // 3. Lab Measurement Ruler Mat on the right tabletop (measures spray range!)
  const rulerMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.rulerMatMap,
      roughness: 0.72,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  const rulerMesh = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(7.2, 1.35)),
    rulerMat
  );
  rulerMesh.rotation.x = -Math.PI / 2;
  rulerMesh.position.set(5.35, 0.015, 1.15);
  rulerMesh.receiveShadow = true;
  root.add(rulerMesh);

  // 4. Shallow Acrylic Water Catch Tray on the right side of the bench
  const trayMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.28,
      metalness: 0.08,
    })
  );
  const trayFloor = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(6.8, 0.05, 1.85)),
    trayMat
  );
  trayFloor.position.set(5.35, 0.025, -0.45);
  trayFloor.receiveShadow = true;
  root.add(trayFloor);

  // Tray raised low walls
  const longWallGeo = trackGeo(new THREE.BoxGeometry(6.8, 0.16, 0.08));
  const shortWallGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.16, 1.85));
  for (const zOff of [-0.92, 0.92]) {
    const w = new THREE.Mesh(longWallGeo, trayMat);
    w.position.set(5.35, 0.08, -0.45 + zOff);
    root.add(w);
  }
  for (const xOff of [-3.4, 3.4]) {
    const w = new THREE.Mesh(shortWallGeo, trayMat);
    w.position.set(5.35 + xOff, 0.08, -0.45);
    root.add(w);
  }

  // Wet glistening splash puddle shimmer inside the catch tray when water lands
  const puddleMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    })
  );
  const puddleMesh = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(0.65, 28)),
    puddleMat
  );
  puddleMesh.rotation.x = -Math.PI / 2;
  puddleMesh.position.set(4.5, 0.06, -0.2);
  root.add(puddleMesh);

  let wetness = 0;

  const update = (dt: number, elapsed: number, sprayIntensity: number) => {
    if (sprayIntensity > 0.05) {
      wetness = Math.min(1, wetness + dt * 0.45);
      // Shift puddle center outward with higher spray range
      const targetX = 2.8 + sprayIntensity * 4.4;
      puddleMesh.position.x = THREE.MathUtils.damp(puddleMesh.position.x, targetX, 3.5, dt);
      const shimmer = 1 + Math.sin(elapsed * 8) * 0.08;
      puddleMesh.scale.set(1.4 * shimmer, 0.72 * shimmer, 1);
    } else {
      wetness = Math.max(0, wetness - dt * 0.08);
    }
    puddleMat.opacity = wetness * 0.34;
  };

  const dispose = () => {
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
  };

  return {
    root,
    update,
    dispose,
  };
}
