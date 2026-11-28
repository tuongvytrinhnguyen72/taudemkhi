import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { NozzleState, SprayerPartId } from '../types/simulation';
import type { SprayerTextureSet } from './proceduralTextures';

export interface SprayerRig {
  root: THREE.Group;
  pumpHandleGroup: THREE.Group;
  triggerPivotGroup: THREE.Group;
  interactiveMeshes: THREE.Object3D[];
  pumpDragMeshes: THREE.Object3D[];
  valveTriggerMeshes: THREE.Object3D[];
  labelAnchors: Record<SprayerPartId, THREE.Object3D>;
  highlightPart: (partId: SprayerPartId | null) => void;
  update: (params: {
    dt: number;
    elapsed: number;
    waterFraction: number;
    pumpPosition: number; // 0..1
    pumpVelocity: number;
    lastInjectIntensity: number;
    deltaPRatio: number; // 0..1
    valveOpen: boolean;
    nozzleState: NozzleState;
    sprayIntensity: number; // 0..1
    waterRippleEnergy: number;
    showArrows: boolean;
  }) => void;
  dispose: () => void;
}

// Reusable scratch objects (zero GC in animation loop)
const _dummy = new THREE.Object3D();
const _pos = new THREE.Vector3();
const _tan = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();
const _color = new THREE.Color();

// Bottle vertical profile curve (y from 0.0 to 3.78)
const WATER_MIN_Y = 0.1;
const WATER_MAX_Y = 3.22;
const PISTON_MIN_Y = 1.18;
const PISTON_TRAVEL_Y = 1.76;

export function bottleOuterRadiusAtY(y: number): number {
  if (y <= 0.14) return 1.24 + (y / 0.14) * 0.12; // rounded bottom foot
  if (y <= 2.62) {
    const t = (y - 0.14) / (2.62 - 0.14);
    return 1.36 - t * 0.18; // sleek ergonomic taper
  }
  if (y <= 3.44) {
    const t = (y - 2.62) / (3.44 - 2.62);
    // Smooth cosine shoulder curve to neck
    const s = 0.5 - 0.5 * Math.cos(t * Math.PI);
    return 1.18 - s * 0.62;
  }
  return 0.56; // threaded neck
}

function bottleInnerRadiusAtY(y: number): number {
  return Math.max(0.45, bottleOuterRadiusAtY(y) - 0.055);
}

function createDownArrowGeometry(): THREE.BufferGeometry {
  const shaft = new THREE.CylinderGeometry(0.028, 0.028, 0.28, 10);
  shaft.translate(0, 0.14, 0);
  const head = new THREE.ConeGeometry(0.072, 0.18, 12);
  head.rotateX(Math.PI); // point downward (-Y)
  head.translate(0, -0.05, 0);
  const merged = mergeGeometries([shaft, head]);
  shaft.dispose();
  head.dispose();
  return merged ?? new THREE.ConeGeometry(0.07, 0.24, 12);
}

function createUpArrowGeometry(): THREE.BufferGeometry {
  const shaft = new THREE.CylinderGeometry(0.018, 0.018, 0.14, 8);
  shaft.translate(0, -0.04, 0);
  const head = new THREE.ConeGeometry(0.044, 0.11, 10);
  head.translate(0, 0.08, 0);
  const merged = mergeGeometries([shaft, head]);
  shaft.dispose();
  head.dispose();
  return merged ?? new THREE.ConeGeometry(0.04, 0.16, 10);
}

interface SprayDrop {
  active: boolean;
  age: number;
  maxAge: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  isMist: boolean;
}

interface RisingBubble {
  active: boolean;
  x: number;
  y: number;
  z: number;
  speed: number;
  size: number;
  wobbleOffset: number;
}

export function buildSprayer(
  textures: SprayerTextureSet,
  isSoftwareGl: boolean
): SprayerRig {
  const root = new THREE.Group();
  root.name = 'WaterSprayerRoot';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const interactiveMeshes: THREE.Object3D[] = [];
  const pumpDragMeshes: THREE.Object3D[] = [];
  const valveTriggerMeshes: THREE.Object3D[] = [];

  const partMaterials: Record<SprayerPartId, THREE.MeshStandardMaterial[]> = {
    pumpHandle: [],
    piston: [],
    cylinder: [],
    waterTube: [],
    valve: [],
    nozzle: [],
  };

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const tagPart = (obj: THREE.Object3D, partId: SprayerPartId) => {
    obj.userData.partId = partId;
    interactiveMeshes.push(obj);
  };

  // =========================================================================
  // CALIBRATED PBR MATERIALS (distinct roughness & metalness per material)
  // =========================================================================
  // Crystal-clear transparent PET bottle shell (100% see-through inside)
  const bottleGlassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xf4faff,
      roughness: 0.07,
      metalness: 0.02,
      transparent: true,
      opacity: isSoftwareGl ? 0.22 : 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      reflectivity: 0.9,
      depthWrite: false,
      side: THREE.FrontSide,
    })
  );

  // Subtle translucent interior rim highlight so bottle silhouette stays crisp
  const bottleBackWallMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xe0f2fe,
      roughness: 0.12,
      metalness: 0.02,
      transparent: true,
      opacity: 0.1,
      depthWrite: false,
      side: THREE.BackSide,
    })
  );

  // Printed ml graduation markings overlay
  const bottleScaleMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: textures.bottleScaleMap,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );

  // Light aqua-blue water inside bottle
  const waterBodyMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      roughness: 0.1,
      metalness: 0.02,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );

  const waterSurfaceMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x7dd3fc,
      emissive: 0x0284c7,
      emissiveIntensity: 0.1,
      roughness: 0.06,
      metalness: 0.05,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );

  // Green molded polypropylene cap, handle & head assembly (matching Hình 16.11)
  const greenPlasticMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x16a34a,
      roughness: 0.42,
      metalness: 0.06,
    })
  );

  const greenCapKnurledMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x15803d,
      bumpMap: textures.capGripBumpMap,
      bumpScale: 0.035,
      roughness: 0.48,
      metalness: 0.05,
    })
  );

  // Trigger / Valve lever (distinct bright emerald-lime & dark pad)
  const valveTriggerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      roughness: 0.34,
      metalness: 0.08,
    })
  );
  partMaterials.valve.push(valveTriggerMat);

  const valvePinMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      roughness: 0.25,
      metalness: 0.78,
    })
  );
  partMaterials.valve.push(valvePinMat);

  // Yellow T-handle pump grip (matching Hình 16.11)
  const yellowPumpMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      roughness: 0.34,
      metalness: 0.08,
    })
  );
  partMaterials.pumpHandle.push(yellowPumpMat);

  const yellowFilterMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xeab308,
      roughness: 0.44,
      metalness: 0.12,
    })
  );
  partMaterials.waterTube.push(yellowFilterMat);

  // Brushed stainless steel plunger rod
  const steelRodMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.18,
      metalness: 0.9,
    })
  );
  partMaterials.piston.push(steelRodMat);

  // Piston core + matte dark rubber O-ring seals
  const pistonCoreMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      roughness: 0.32,
      metalness: 0.35,
    })
  );
  partMaterials.piston.push(pistonCoreMat);

  const rubberSealMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.85,
      metalness: 0.04,
    })
  );
  partMaterials.piston.push(rubberSealMat);

  // Transparent polycarbonate cylinder tube (center of bottle)
  const cylinderTubeMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xdbeafe,
      roughness: 0.12,
      metalness: 0.04,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );

  const cylinderCollarMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.35,
      metalness: 0.55,
    })
  );
  partMaterials.cylinder.push(cylinderCollarMat);

  // Right-side dip tube (slender translucent-white pipe)
  const waterTubeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.25,
      metalness: 0.05,
      transparent: true,
      opacity: 0.82,
    })
  );
  partMaterials.waterTube.push(waterTubeMat);

  // Brass / copper-orange spray nozzle on the right (matching Hình 16.11)
  const brassNozzleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd97706,
      roughness: 0.24,
      metalness: 0.8,
    })
  );
  partMaterials.nozzle.push(brassNozzleMat);

  const copperTipMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xea580c,
      roughness: 0.26,
      metalness: 0.72,
    })
  );
  partMaterials.nozzle.push(copperTipMat);

  // =========================================================================
  // 1. TRANSPARENT BOTTLE SHELL ("Thân bình trong suốt")
  // =========================================================================
  const bottlePoints: THREE.Vector2[] = [];
  const profileSteps = 32;
  bottlePoints.push(new THREE.Vector2(0.01, 0.0));
  bottlePoints.push(new THREE.Vector2(1.22, 0.0));
  for (let i = 0; i <= profileSteps; i++) {
    const y = (i / profileSteps) * 3.68;
    bottlePoints.push(new THREE.Vector2(bottleOuterRadiusAtY(y), y));
  }
  const bottleGeo = trackGeo(new THREE.LatheGeometry(bottlePoints, 48));

  const bottleBackMesh = new THREE.Mesh(bottleGeo, bottleBackWallMat);
  bottleBackMesh.renderOrder = 1;
  root.add(bottleBackMesh);

  const bottleOuterMesh = new THREE.Mesh(bottleGeo, bottleGlassMat);
  bottleOuterMesh.renderOrder = 12;
  root.add(bottleOuterMesh);

  // Subtle base glass thickness ring resting flush on table
  const baseRingMesh = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(1.24, 0.045, 12, 48)),
    trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0xcbe8fa,
        roughness: 0.14,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      })
    )
  );
  baseRingMesh.rotation.x = Math.PI / 2;
  baseRingMesh.position.y = 0.045;
  baseRingMesh.renderOrder = 11;
  root.add(baseRingMesh);

  // Printed ml graduation markings on front wall
  const scaleCylinderGeo = trackGeo(
    new THREE.CylinderGeometry(1.21, 1.35, 2.38, 40, 1, true)
  );
  const scaleOverlayMesh = new THREE.Mesh(scaleCylinderGeo, bottleScaleMat);
  scaleOverlayMesh.position.y = 1.38;
  scaleOverlayMesh.rotation.y = -Math.PI * 0.48;
  scaleOverlayMesh.renderOrder = 13;
  root.add(scaleOverlayMesh);

  // =========================================================================
  // 2. DYNAMIC WATER VOLUME & RIPPLING MENISCUS SURFACE
  // =========================================================================
  const waterRadSegs = 40;
  const waterHeightSegs = 14;
  const waterWallGeo = trackGeo(
    new THREE.CylinderGeometry(1, 1, 1, waterRadSegs, waterHeightSegs, true)
  );
  const waterWallMesh = new THREE.Mesh(waterWallGeo, waterBodyMat);
  waterWallMesh.renderOrder = 3;
  root.add(waterWallMesh);

  const waterBottomDisc = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(bottleInnerRadiusAtY(WATER_MIN_Y), 36)),
    waterBodyMat
  );
  waterBottomDisc.rotation.x = Math.PI / 2;
  waterBottomDisc.position.y = WATER_MIN_Y;
  waterBottomDisc.renderOrder = 3;
  root.add(waterBottomDisc);

  const waterTopMesh = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(1, 44)),
    waterSurfaceMat
  );
  waterTopMesh.rotation.x = -Math.PI / 2;
  waterTopMesh.renderOrder = 4;
  root.add(waterTopMesh);

  // Subtle meniscus rim ring hugging bottle wall at water level
  const meniscusRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(1, 0.018, 8, 44)),
    trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xe0f2fe,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      })
    )
  );
  meniscusRing.rotation.x = Math.PI / 2;
  meniscusRing.renderOrder = 5;
  root.add(meniscusRing);

  const updateWaterGeometry = (surfaceY: number) => {
    const posAttr = waterWallGeo.attributes.position as THREE.BufferAttribute;
    const clampedTop = Math.max(WATER_MIN_Y + 0.03, surfaceY);
    const spanY = clampedTop - WATER_MIN_Y;

    // CylinderGeometry vertices are ordered row-by-row from top (+0.5) to bottom (-0.5)
    for (let row = 0; row <= waterHeightSegs; row++) {
      const fracFromTop = row / waterHeightSegs;
      const y = clampedTop - fracFromTop * spanY;
      const r = bottleInnerRadiusAtY(y) - 0.012;
      for (let col = 0; col <= waterRadSegs; col++) {
        const idx = row * (waterRadSegs + 1) + col;
        const theta = (col / waterRadSegs) * Math.PI * 2;
        posAttr.setXYZ(idx, Math.sin(theta) * r, y, Math.cos(theta) * r);
      }
    }
    posAttr.needsUpdate = true;
    waterWallGeo.computeVertexNormals();

    const topR = bottleInnerRadiusAtY(clampedTop) - 0.015;
    waterTopMesh.position.y = clampedTop;
    waterTopMesh.scale.set(topR, topR, 1);

    meniscusRing.position.y = clampedTop;
    meniscusRing.scale.set(topR, topR, 1);
  };
  let lastBuiltWaterY = -1;

  // =========================================================================
  // 3. CENTRAL TRANSPARENT CYLINDER ("Ống xi lanh") & ONE-WAY CHECK VALVE
  // =========================================================================
  const cylinderTopY = 3.75;
  const cylinderBottomY = 0.96;
  const cylinderLen = cylinderTopY - cylinderBottomY;
  const cylinderMidY = (cylinderTopY + cylinderBottomY) * 0.5;

  const cylinderMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.28, 0.28, cylinderLen, 28, 1, true)),
    cylinderTubeMat
  );
  cylinderMesh.position.set(0, cylinderMidY, 0);
  cylinderMesh.renderOrder = 7;
  tagPart(cylinderMesh, 'cylinder');
  root.add(cylinderMesh);

  // Subtle structural rings along cylinder top & bottom for clear visual read
  const cylBottomCap = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.295, 0.25, 0.14, 24)),
    cylinderCollarMat
  );
  cylBottomCap.position.set(0, cylinderBottomY - 0.04, 0);
  tagPart(cylBottomCap, 'cylinder');
  root.add(cylBottomCap);

  // Tiny check valve tip at bottom of cylinder (pulses open during downstroke)
  const checkValveTip = new THREE.Mesh(
    trackGeo(new THREE.ConeGeometry(0.11, 0.12, 16)),
    rubberSealMat
  );
  checkValveTip.rotation.x = Math.PI;
  checkValveTip.position.set(0, cylinderBottomY - 0.14, 0);
  root.add(checkValveTip);

  // Cylinder graduation trim ring
  const cylMidRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.285, 0.012, 8, 28)),
    cylinderCollarMat
  );
  cylMidRing.rotation.x = Math.PI / 2;
  cylMidRing.position.set(0, 2.35, 0);
  root.add(cylMidRing);

  // =========================================================================
  // 4. MOVING PISTON ("Pit-tông"), ROD & YELLOW T-HANDLE ("Tay bơm")
  // =========================================================================
  const pumpHandleGroup = new THREE.Group();
  pumpHandleGroup.position.set(0, PISTON_MIN_Y, 0);
  root.add(pumpHandleGroup);

  // Piston core inside cylinder (local y = 0)
  const pistonCore = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.235, 0.235, 0.22, 24)),
    pistonCoreMat
  );
  pistonCore.castShadow = true;
  tagPart(pistonCore, 'piston');
  pumpHandleGroup.add(pistonCore);

  // Dual black rubber O-ring seals hugging inner cylinder wall
  for (const ry of [-0.065, 0.065]) {
    const oRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.242, 0.03, 10, 28)),
      rubberSealMat
    );
    oRing.rotation.x = Math.PI / 2;
    oRing.position.y = ry;
    tagPart(oRing, 'piston');
    pumpHandleGroup.add(oRing);
  }

  // Polished steel plunger rod rising from piston up to T-handle
  const rodLength = 3.12;
  const plungerRod = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.068, 0.068, rodLength, 18)),
    steelRodMat
  );
  plungerRod.position.y = rodLength * 0.5;
  plungerRod.castShadow = true;
  tagPart(plungerRod, 'pumpHandle');
  pumpDragMeshes.push(plungerRod);
  pumpHandleGroup.add(plungerRod);

  // Yellow T-Handle neck & ergonomic crossbar at top of rod (local y = rodLength)
  const tNeck = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.16, 0.13, 0.28, 18)),
    yellowPumpMat
  );
  tNeck.position.y = rodLength + 0.05;
  tNeck.castShadow = true;
  tagPart(tNeck, 'pumpHandle');
  pumpDragMeshes.push(tNeck);
  pumpHandleGroup.add(tNeck);

  const tBar = new THREE.Mesh(
    trackGeo(new THREE.CapsuleGeometry(0.145, 1.38, 10, 20)),
    yellowPumpMat
  );
  tBar.rotation.z = Math.PI / 2;
  tBar.position.y = rodLength + 0.22;
  tBar.castShadow = true;
  tagPart(tBar, 'pumpHandle');
  pumpDragMeshes.push(tBar);
  pumpHandleGroup.add(tBar);

  // Generous invisible drag hit-box around yellow T-handle for effortless touch/mouse dragging
  const tDragProxy = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.15, 0.72, 0.72)),
    trackMat(new THREE.MeshBasicMaterial({ visible: false }))
  );
  tDragProxy.position.y = rodLength + 0.22;
  tagPart(tDragProxy, 'pumpHandle');
  pumpDragMeshes.push(tDragProxy);
  pumpHandleGroup.add(tDragProxy);

  // =========================================================================
  // 5. GREEN CAP HEAD, CURVED LEFT HANDLE & TRIGGER VALVE ("Van")
  // =========================================================================
  const headGroup = new THREE.Group();
  root.add(headGroup);

  // Threaded knurled lower collar
  const capSkirt = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.64, 0.65, 0.44, 36)),
    greenCapKnurledMat
  );
  capSkirt.position.set(0, 3.62, 0);
  capSkirt.castShadow = true;
  capSkirt.receiveShadow = true;
  headGroup.add(capSkirt);

  // Upper molded green head dome
  const capDome = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.52, 0.64, 0.34, 32)),
    greenPlasticMat
  );
  capDome.position.set(0, 3.98, 0);
  capDome.castShadow = true;
  headGroup.add(capDome);

  // Central shaft guide bushing on top of green cap
  const shaftCollar = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.18, 0.22, 0.18, 20)),
    rubberSealMat
  );
  shaftCollar.position.set(0, 4.18, 0);
  headGroup.add(shaftCollar);

  // Horizontal green valve manifold spanning left (-X) to right (+X)
  const manifoldBody = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.75, 0.42, 0.56)),
    greenPlasticMat
  );
  manifoldBody.position.set(-0.08, 3.86, 0);
  manifoldBody.castShadow = true;
  headGroup.add(manifoldBody);

  // Curved Ergonomic Handle sweeping down on the LEFT (-X side, matching Hình 16.11)
  const handleCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.78, 3.88, 0),
    new THREE.Vector3(-1.52, 3.68, 0),
    new THREE.Vector3(-1.74, 2.95, 0),
    new THREE.Vector3(-1.68, 2.15, 0),
    new THREE.Vector3(-1.34, 1.72, 0),
  ]);
  const handleMesh = new THREE.Mesh(
    trackGeo(new THREE.TubeGeometry(handleCurve, 28, 0.145, 14, false)),
    greenPlasticMat
  );
  handleMesh.castShadow = true;
  headGroup.add(handleMesh);

  // Lower handle end-cap
  const handleEndCap = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.145, 14, 12)),
    greenPlasticMat
  );
  handleEndCap.position.set(-1.34, 1.72, 0);
  headGroup.add(handleEndCap);

  // Trigger / Valve Lever above left handle (pivots down when pressed!)
  const triggerPivotGroup = new THREE.Group();
  triggerPivotGroup.position.set(-0.78, 4.02, 0);
  headGroup.add(triggerPivotGroup);

  const triggerArm = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.86, 0.13, 0.24)),
    valveTriggerMat
  );
  triggerArm.position.set(-0.4, 0.08, 0);
  triggerArm.rotation.z = -0.18;
  triggerArm.castShadow = true;
  tagPart(triggerArm, 'valve');
  valveTriggerMeshes.push(triggerArm);
  triggerPivotGroup.add(triggerArm);

  // Thumb pad at end of trigger lever
  const thumbPad = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.18, 0.16, 0.1, 18)),
    valveTriggerMat
  );
  thumbPad.position.set(-0.78, 0.15, 0);
  thumbPad.rotation.z = -0.22;
  thumbPad.castShadow = true;
  tagPart(thumbPad, 'valve');
  valveTriggerMeshes.push(thumbPad);
  triggerPivotGroup.add(thumbPad);

  // Visible brass Valve Plunger Pin inside valve seat (depresses when lever pressed)
  const valvePinMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 0.34, 16)),
    valvePinMat
  );
  valvePinMesh.position.set(-0.62, 4.02, 0);
  tagPart(valvePinMesh, 'valve');
  valveTriggerMeshes.push(valvePinMesh);
  headGroup.add(valvePinMesh);

  // Generous invisible trigger hit proxy for easy clicking/holding
  const valveHitProxy = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.15, 0.62, 0.62)),
    trackMat(new THREE.MeshBasicMaterial({ visible: false }))
  );
  valveHitProxy.position.set(-0.42, 0.12, 0);
  tagPart(valveHitProxy, 'valve');
  valveTriggerMeshes.push(valveHitProxy);
  triggerPivotGroup.add(valveHitProxy);

  // =========================================================================
  // 6. BRASS / ORANGE SPRAY NOZZLE POINTING RIGHT ("Vòi phun")
  // =========================================================================
  const nozzleGroup = new THREE.Group();
  nozzleGroup.position.set(0.76, 3.86, 0);
  headGroup.add(nozzleGroup);

  // Hex mounting collar
  const hexNut = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.21, 0.21, 0.22, 6)),
    brassNozzleMat
  );
  hexNut.rotation.z = -Math.PI / 2;
  hexNut.position.x = 0.08;
  hexNut.castShadow = true;
  tagPart(hexNut, 'nozzle');
  nozzleGroup.add(hexNut);

  // Sculpted brass nozzle wand + copper-orange flared cone tip (LatheGeometry)
  const nozzlePoints = [
    new THREE.Vector2(0.11, 0.16),
    new THREE.Vector2(0.11, 0.62),
    new THREE.Vector2(0.15, 0.68),
    new THREE.Vector2(0.15, 0.86),
    new THREE.Vector2(0.09, 0.94),
    new THREE.Vector2(0.04, 0.96),
  ];
  const nozzleBarrelGeo = trackGeo(new THREE.LatheGeometry(nozzlePoints, 24));
  nozzleBarrelGeo.rotateZ(-Math.PI / 2);
  const nozzleBarrel = new THREE.Mesh(nozzleBarrelGeo, brassNozzleMat);
  nozzleBarrel.castShadow = true;
  tagPart(nozzleBarrel, 'nozzle');
  nozzleGroup.add(nozzleBarrel);

  // Distinct copper-orange adjustable mist tip cap
  const nozzleTipCap = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.135, 0.165, 0.28, 22)),
    copperTipMat
  );
  nozzleTipCap.rotation.z = -Math.PI / 2;
  nozzleTipCap.position.x = 0.84;
  nozzleTipCap.castShadow = true;
  tagPart(nozzleTipCap, 'nozzle');
  nozzleGroup.add(nozzleTipCap);

  // Tiny dark spray orifice opening
  const nozzleOrifice = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.036, 0.036, 0.04, 14)),
    rubberSealMat
  );
  nozzleOrifice.rotation.z = -Math.PI / 2;
  nozzleOrifice.position.x = 0.99;
  nozzleGroup.add(nozzleOrifice);

  const nozzleTipWorldX = 0.76 + 1.0; // 1.76
  const nozzleTipWorldY = 3.86;

  // =========================================================================
  // 7. RIGHT-SIDE WATER DIP TUBE ("Ống nước") & YELLOW BOTTOM FILTER
  // =========================================================================
  const waterTubeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.86, 0.26, 0.06),
    new THREE.Vector3(0.84, 1.15, 0.05),
    new THREE.Vector3(0.78, 2.35, 0.03),
    new THREE.Vector3(0.56, 3.25, 0.01),
    new THREE.Vector3(0.36, 3.68, 0.0),
  ]);
  const waterTubeMesh = new THREE.Mesh(
    trackGeo(new THREE.TubeGeometry(waterTubeCurve, 36, 0.058, 12, false)),
    waterTubeMat
  );
  waterTubeMesh.renderOrder = 6;
  tagPart(waterTubeMesh, 'waterTube');
  root.add(waterTubeMesh);

  // Yellow bottom strainer filter ("Đầu lọc màu vàng") sitting right near bottle bottom
  const filterGroup = new THREE.Group();
  filterGroup.position.set(0.86, 0.2, 0.06);
  root.add(filterGroup);

  const filterBody = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.115, 0.135, 0.24, 18)),
    yellowFilterMat
  );
  filterBody.renderOrder = 6;
  tagPart(filterBody, 'waterTube');
  filterGroup.add(filterBody);

  // Strainer horizontal slots ring
  for (const fy of [-0.06, 0, 0.06]) {
    const slotRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.125, 0.012, 6, 18)),
      rubberSealMat
    );
    slotRing.rotation.x = Math.PI / 2;
    slotRing.position.y = fy;
    slotRing.renderOrder = 6;
    filterGroup.add(slotRing);
  }

  // Animated upward water-flow arrows inside Ống nước when spraying
  const tubeFlowCount = 12;
  const upArrowGeo = trackGeo(createUpArrowGeometry());
  const tubeFlowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x0284c7,
    })
  );
  const tubeFlowInstanced = new THREE.InstancedMesh(upArrowGeo, tubeFlowMat, tubeFlowCount);
  tubeFlowInstanced.frustumCulled = false;
  tubeFlowInstanced.renderOrder = 8;
  root.add(tubeFlowInstanced);

  // =========================================================================
  // 8. COMPRESSED AIR PARTICLES & DOWNWARD PRESSURE ARROWS IN AIR CHAMBER
  // =========================================================================
  const airParticleCount = 88;
  const airParticleGeo = trackGeo(new THREE.SphereGeometry(0.036, 10, 8));
  const airParticleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.35,
      roughness: 0.25,
      metalness: 0.05,
    })
  );
  const airParticlesInstanced = new THREE.InstancedMesh(
    airParticleGeo,
    airParticleMat,
    airParticleCount
  );
  airParticlesInstanced.frustumCulled = false;
  airParticlesInstanced.renderOrder = 7;
  root.add(airParticlesInstanced);

  const airSeeds = Array.from({ length: airParticleCount }, (_, i) => ({
    angle: (i * 2.39996) % (Math.PI * 2),
    radiusFrac: 0.32 + ((i * 37) % 100) / 160,
    heightFrac: ((i * 53) % 100) / 100,
    speedA: 0.9 + (i % 7) * 0.22,
    speedY: 1.2 + (i % 5) * 0.35,
    phase: i * 0.71,
  }));

  // Downward Pressure Arrows pushing onto the water meniscus ("Mũi tên áp lực ép xuống mặt nước")
  const pressureArrowCount = 8;
  const downArrowGeo = trackGeo(createDownArrowGeometry());
  const pressureArrowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf97316,
      emissive: 0xea580c,
      emissiveIntensity: 0.45,
      roughness: 0.3,
      metalness: 0.1,
    })
  );
  const pressureArrowsInstanced = new THREE.InstancedMesh(
    downArrowGeo,
    pressureArrowMat,
    pressureArrowCount
  );
  pressureArrowsInstanced.frustumCulled = false;
  pressureArrowsInstanced.renderOrder = 9;
  root.add(pressureArrowsInstanced);

  // Cylinder compression arrows (inside cylinder showing piston pushing air down)
  const cylArrowCount = 3;
  const cylArrowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xeab308,
    })
  );
  const cylArrowsInstanced = new THREE.InstancedMesh(
    downArrowGeo,
    cylArrowMat,
    cylArrowCount
  );
  cylArrowsInstanced.frustumCulled = false;
  cylArrowsInstanced.renderOrder = 8;
  root.add(cylArrowsInstanced);

  // Rising air bubbles released from bottom of cylinder during downstroke
  const bubbleCount = 26;
  const bubbleGeo = trackGeo(new THREE.SphereGeometry(0.05, 10, 8));
  const bubbleMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.05,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    })
  );
  const bubblesInstanced = new THREE.InstancedMesh(bubbleGeo, bubbleMat, bubbleCount);
  bubblesInstanced.frustumCulled = false;
  bubblesInstanced.renderOrder = 8;
  root.add(bubblesInstanced);

  const bubbles: RisingBubble[] = Array.from({ length: bubbleCount }, () => ({
    active: false,
    x: 0,
    y: cylinderBottomY,
    z: 0,
    speed: 1.5,
    size: 0.5,
    wobbleOffset: Math.random() * Math.PI * 2,
  }));

  // =========================================================================
  // 9. BALLISTIC WATER SPRAY JET & FINE MIST PARTICLES (Out of Brass Nozzle)
  // =========================================================================
  const sprayCount = 170;
  const sprayDropGeo = trackGeo(new THREE.PlaneGeometry(0.18, 0.18));
  const sprayDropMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: textures.dropletSpriteMap,
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  const sprayInstanced = new THREE.InstancedMesh(sprayDropGeo, sprayDropMat, sprayCount);
  sprayInstanced.frustumCulled = false;
  sprayInstanced.renderOrder = 14;
  root.add(sprayInstanced);

  // Core coherent liquid stream near nozzle exit (makes jet look rich and physical)
  const coreStreamMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
  );
  const coreStreamCone = new THREE.Mesh(
    trackGeo(new THREE.ConeGeometry(0.24, 1.5, 16, 1, true)),
    coreStreamMat
  );
  coreStreamCone.rotation.z = Math.PI / 2;
  coreStreamCone.position.set(nozzleTipWorldX + 0.72, nozzleTipWorldY - 0.04, 0);
  coreStreamCone.renderOrder = 13;
  root.add(coreStreamCone);

  const drops: SprayDrop[] = Array.from({ length: sprayCount }, () => ({
    active: false,
    age: 0,
    maxAge: 1,
    x: nozzleTipWorldX,
    y: nozzleTipWorldY,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    size: 0.4,
    isMist: false,
  }));
  let nextDropIdx = 0;
  let spawnAccumulator = 0;
  let bubbleSpawnAccum = 0;
  let tubeFlowPhase = 0;

  // =========================================================================
  // 10. ANATOMICAL 3D ANCHORS FOR EXACT 6 TEXTBOOK LABELS (Hình 16.11)
  // =========================================================================
  const makeAnchor = (parent: THREE.Object3D, x: number, y: number, z: number) => {
    const obj = new THREE.Object3D();
    obj.position.set(x, y, z);
    parent.add(obj);
    return obj;
  };

  const labelAnchors: Record<SprayerPartId, THREE.Object3D> = {
    pumpHandle: makeAnchor(pumpHandleGroup, 0.35, rodLength + 0.24, 0),
    piston: makeAnchor(pumpHandleGroup, -0.25, 0.0, 0),
    cylinder: makeAnchor(root, -0.28, 1.72, 0.08),
    waterTube: makeAnchor(root, 0.85, 1.55, 0.06),
    valve: makeAnchor(triggerPivotGroup, -0.45, 0.16, 0),
    nozzle: makeAnchor(root, 1.55, 3.86, 0),
  };

  // Highlight selected part subtly
  const highlightPart = (partId: SprayerPartId | null) => {
    (Object.keys(partMaterials) as SprayerPartId[]).forEach((pid) => {
      const isActive = pid === partId;
      partMaterials[pid].forEach((m) => {
        m.emissive.setHex(isActive ? 0x0284c7 : 0x000000);
        m.emissiveIntensity = isActive ? 0.36 : 0;
      });
    });
  };

  // =========================================================================
  // PER-FRAME ANIMATION UPDATE
  // =========================================================================
  let triggerAngle = 0;

  const update: SprayerRig['update'] = ({
    dt,
    elapsed,
    waterFraction,
    pumpPosition,
    pumpVelocity,
    lastInjectIntensity,
    deltaPRatio,
    valveOpen,
    nozzleState,
    sprayIntensity,
    waterRippleEnergy,
    showArrows,
  }) => {
    // 1. Update water volume geometry & meniscus ripple
    const waterSurfaceY = WATER_MIN_Y + waterFraction * (WATER_MAX_Y - WATER_MIN_Y);
    if (Math.abs(waterSurfaceY - lastBuiltWaterY) > 0.002) {
      updateWaterGeometry(waterSurfaceY);
      lastBuiltWaterY = waterSurfaceY;
    }
    const rippleBob = Math.sin(elapsed * 12) * 0.012 * waterRippleEnergy;
    waterTopMesh.position.y = waterSurfaceY + rippleBob;
    meniscusRing.position.y = waterSurfaceY + rippleBob;

    // 2. Move Piston & Yellow T-Handle vertically in 1:1 sync
    const pistonY = PISTON_MIN_Y + pumpPosition * PISTON_TRAVEL_Y;
    pumpHandleGroup.position.y = pistonY;

    // Pulse check valve tip slightly when air injects downward
    checkValveTip.position.y = cylinderBottomY - 0.14 - lastInjectIntensity * 0.045;

    // 3. Smoothly pivot trigger lever & depress internal brass valve pin
    const targetTriggerAngle = valveOpen ? 0.24 : 0;
    triggerAngle = THREE.MathUtils.damp(triggerAngle, targetTriggerAngle, 18, dt);
    triggerPivotGroup.rotation.z = triggerAngle;
    valvePinMesh.position.y = 4.02 - (triggerAngle / 0.24) * 0.11;

    // 4. Update Compressed Air Particles inside Air Chamber (above waterSurfaceY)
    const airBottomY = Math.min(WATER_MAX_Y - 0.18, waterSurfaceY + 0.14);
    const airTopY = 3.32;
    const airSpanY = Math.max(0.18, airTopY - airBottomY);
    const activeAirCount = Math.round(20 + deltaPRatio * (airParticleCount - 20));
    const speedBoost = 0.75 + deltaPRatio * 2.4;

    // Shift air particle color from cool pale sky to richer pressured cyan-amber
    _color.setHex(0x38bdf8).lerp(new THREE.Color(0x0284c7), deltaPRatio);
    airParticleMat.color.copy(_color);
    airParticleMat.emissiveIntensity = 0.2 + deltaPRatio * 0.55;

    for (let i = 0; i < airParticleCount; i++) {
      if (i >= activeAirCount) {
        _dummy.position.set(0, -10, 0);
        _dummy.scale.setScalar(0.0001);
        _dummy.updateMatrix();
        airParticlesInstanced.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      const s = airSeeds[i];
      const yNorm = 0.5 + 0.45 * Math.sin(elapsed * s.speedY * speedBoost + s.phase);
      const y = airBottomY + yNorm * airSpanY;
      const maxR = Math.max(0.36, bottleInnerRadiusAtY(y) - 0.12);
      // Keep outside central cylinder (r > 0.34)
      const r = 0.36 + (maxR - 0.36) * Math.min(1, s.radiusFrac);
      const a = s.angle + elapsed * s.speedA * (0.45 + deltaPRatio * 0.8);

      _dummy.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.setScalar(0.68 + deltaPRatio * 0.42);
      _dummy.updateMatrix();
      airParticlesInstanced.setMatrixAt(i, _dummy.matrix);
    }
    airParticlesInstanced.instanceMatrix.needsUpdate = true;

    // 5. Update Downward Pressure Arrows pushing onto the water meniscus
    const showPressureArrows = showArrows && deltaPRatio > 0.03;
    pressureArrowsInstanced.visible = showPressureArrows;
    if (showPressureArrows) {
      const arrowRingY = Math.min(3.1, waterSurfaceY + 0.34);
      const ringR = Math.max(0.46, Math.min(0.88, bottleInnerRadiusAtY(arrowRingY) * 0.66));
      const pulse = Math.sin(elapsed * 6.5) * 0.04 * deltaPRatio;
      const arrowScale = 0.48 + deltaPRatio * 0.72;

      _color.setHex(0x0ea5e9).lerp(new THREE.Color(0xf97316), Math.min(1, deltaPRatio * 1.25));
      pressureArrowMat.color.copy(_color);
      pressureArrowMat.emissive.copy(_color);
      pressureArrowMat.emissiveIntensity = 0.25 + deltaPRatio * 0.5;

      for (let i = 0; i < pressureArrowCount; i++) {
        const a = (i / pressureArrowCount) * Math.PI * 2 + 0.35;
        _dummy.position.set(Math.cos(a) * ringR, arrowRingY - pulse, Math.sin(a) * ringR);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.set(arrowScale * 0.85, arrowScale, arrowScale * 0.85);
        _dummy.updateMatrix();
        pressureArrowsInstanced.setMatrixAt(i, _dummy.matrix);
      }
      pressureArrowsInstanced.instanceMatrix.needsUpdate = true;
    }

    // 6. Cylinder Pump Stroke Flow Arrows & Rising Air Bubbles
    const pumpingDown = pumpVelocity < -0.15 || lastInjectIntensity > 0.15;
    cylArrowsInstanced.visible = showArrows && pumpingDown && pistonY > cylinderBottomY + 0.35;
    if (cylArrowsInstanced.visible) {
      const span = pistonY - 0.18 - cylinderBottomY;
      for (let i = 0; i < cylArrowCount; i++) {
        const t = ((elapsed * 2.2 + i / cylArrowCount) % 1);
        const y = pistonY - 0.22 - t * Math.max(0.2, span);
        _dummy.position.set(0, y, 0.14);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.setScalar(0.55);
        _dummy.updateMatrix();
        cylArrowsInstanced.setMatrixAt(i, _dummy.matrix);
      }
      cylArrowsInstanced.instanceMatrix.needsUpdate = true;
    }

    // Spawn rising air bubbles from bottom of cylinder when pumping air into water
    if (lastInjectIntensity > 0.15 && waterSurfaceY > cylinderBottomY + 0.08) {
      bubbleSpawnAccum += dt * (18 + lastInjectIntensity * 32);
      while (bubbleSpawnAccum >= 1) {
        bubbleSpawnAccum -= 1;
        const slot = bubbles.find((b) => !b.active);
        if (slot) {
          const ang = Math.random() * Math.PI * 2;
          const rad = 0.08 + Math.random() * 0.2;
          slot.active = true;
          slot.x = Math.cos(ang) * rad;
          slot.y = cylinderBottomY - 0.1;
          slot.z = Math.sin(ang) * rad;
          slot.speed = 1.6 + Math.random() * 1.1;
          slot.size = 0.45 + Math.random() * 0.7;
        }
      }
    }

    for (let i = 0; i < bubbleCount; i++) {
      const b = bubbles[i];
      if (b.active) {
        b.y += b.speed * dt;
        // Drift outward around cylinder wall as they rise
        const rNow = Math.hypot(b.x, b.z);
        if (rNow < 0.38) {
          const push = (0.38 - rNow) * dt * 4.5;
          const ang = Math.atan2(b.z, b.x);
          b.x += Math.cos(ang) * push;
          b.z += Math.sin(ang) * push;
        }
        if (b.y >= waterSurfaceY - 0.03) {
          b.active = false;
        }
      }

      if (b.active) {
        const wob = Math.sin(elapsed * 8 + b.wobbleOffset) * 0.025;
        _dummy.position.set(b.x + wob, b.y, b.z);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.setScalar(b.size);
      } else {
        _dummy.position.set(0, -10, 0);
        _dummy.scale.setScalar(0.0001);
      }
      _dummy.updateMatrix();
      bubblesInstanced.setMatrixAt(i, _dummy.matrix);
    }
    bubblesInstanced.instanceMatrix.needsUpdate = true;

    // 7. Upward Water Flow Arrows inside "Ống nước" while Spraying
    const isSprayingWater = nozzleState === 'spraying' && sprayIntensity > 0.02;
    tubeFlowInstanced.visible = isSprayingWater;
    if (isSprayingWater) {
      tubeFlowPhase = (tubeFlowPhase + (0.65 + sprayIntensity * 1.55) * dt) % 1;
      for (let i = 0; i < tubeFlowCount; i++) {
        const t = (i / tubeFlowCount + tubeFlowPhase) % 1;
        waterTubeCurve.getPointAt(t, _pos);
        waterTubeCurve.getTangentAt(t, _tan).normalize();
        _quat.setFromUnitVectors(_up, _tan);
        _dummy.position.copy(_pos);
        _dummy.quaternion.copy(_quat);
        _dummy.scale.setScalar(0.75 + sprayIntensity * 0.45);
        _dummy.updateMatrix();
        tubeFlowInstanced.setMatrixAt(i, _dummy.matrix);
      }
      tubeFlowInstanced.instanceMatrix.needsUpdate = true;
    }

    // 8. Ballistic Water Spray Jet & Mist Particles out of Brass Nozzle
    const isEmitting =
      (nozzleState === 'spraying' || nozzleState === 'empty_air') && sprayIntensity > 0.02;
    const isAirMistOnly = nozzleState === 'empty_air';

    coreStreamMat.opacity =
      nozzleState === 'spraying' ? Math.min(0.42, sprayIntensity * 0.45) : 0;
    const coneLen = 0.45 + sprayIntensity * 1.6;
    coreStreamCone.scale.set(0.6 + sprayIntensity * 0.65, coneLen, 0.6 + sprayIntensity * 0.65);
    coreStreamCone.position.set(
      nozzleTipWorldX + coneLen * 0.72,
      nozzleTipWorldY - (1 - sprayIntensity) * 0.12,
      0
    );

    if (isEmitting) {
      const rate = isAirMistOnly ? 45 * sprayIntensity : 110 + sprayIntensity * 150;
      spawnAccumulator += dt * rate;
      while (spawnAccumulator >= 1) {
        spawnAccumulator -= 1;
        const d = drops[nextDropIdx];
        nextDropIdx = (nextDropIdx + 1) % sprayCount;

        // Horizontal speed scales directly with sprayIntensity (which tracks deltaP)
        const baseSpeed = isAirMistOnly
          ? 2.8 + sprayIntensity * 4.2
          : 2.2 + sprayIntensity * 8.6;
        const spreadCone = isAirMistOnly ? 0.34 : 0.08 + sprayIntensity * 0.09;

        d.active = true;
        d.age = 0;
        d.maxAge = isAirMistOnly ? 0.38 : 0.78 + sprayIntensity * 0.42;
        d.x = nozzleTipWorldX;
        d.y = nozzleTipWorldY;
        d.z = (Math.random() - 0.5) * 0.03;
        d.vx = baseSpeed * (0.86 + Math.random() * 0.28);
        d.vy = (Math.random() - 0.45) * baseSpeed * spreadCone + sprayIntensity * 0.32;
        d.vz = (Math.random() - 0.5) * baseSpeed * spreadCone;
        d.size = isAirMistOnly ? 0.6 + Math.random() * 0.7 : 0.38 + Math.random() * 0.55;
        d.isMist = isAirMistOnly || Math.random() > 0.45;
      }
    }

    const gravity = 9.8;
    for (let i = 0; i < sprayCount; i++) {
      const d = drops[i];
      if (d.active) {
        d.age += dt;
        // Light aerodynamic drag slows fine mist particles gracefully
        const airDrag = d.isMist ? 1.35 : 0.45;
        d.vx *= Math.max(0.2, 1 - airDrag * dt);
        d.vz *= Math.max(0.2, 1 - airDrag * dt);
        d.vy -= (d.isMist ? gravity * 0.58 : gravity) * dt;

        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.z += d.vz * dt;

        if (d.y <= 0.04 || d.age >= d.maxAge) {
          d.active = false;
        }
      }

      if (d.active) {
        const lifeFrac = d.age / d.maxAge;
        const expand = d.isMist ? 1 + lifeFrac * 1.45 : 1 + lifeFrac * 0.35;
        const fadeScale = Math.sin(Math.min(1, lifeFrac) * Math.PI);
        const s = Math.max(0.05, d.size * expand * (0.5 + 0.5 * fadeScale));
        _dummy.position.set(d.x, d.y, d.z);
        _dummy.rotation.set(0, 0, elapsed * 2 + i);
        _dummy.scale.setScalar(s);
      } else {
        _dummy.position.set(0, -10, 0);
        _dummy.scale.setScalar(0.0001);
      }
      _dummy.updateMatrix();
      sprayInstanced.setMatrixAt(i, _dummy.matrix);
    }
    sprayInstanced.instanceMatrix.needsUpdate = true;
  };

  const dispose = () => {
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
  };

  return {
    root,
    pumpHandleGroup,
    triggerPivotGroup,
    interactiveMeshes,
    pumpDragMeshes,
    valveTriggerMeshes,
    labelAnchors,
    highlightPart,
    update,
    dispose,
  };
}
