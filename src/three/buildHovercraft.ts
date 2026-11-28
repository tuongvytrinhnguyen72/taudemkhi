import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PartId, SurfaceType } from '../types/simulation';
import type { ProceduralTextureSet } from './proceduralTextures';

export interface HovercraftRig {
  root: THREE.Group;
  cutawayFrontGroup: THREE.Group;
  cutSectionCapsGroup: THREE.Group;
  liftFanRotor: THREE.Group;
  leftPropellerRotor: THREE.Group;
  rightPropellerRotor: THREE.Group;
  cushionVolumeGroup: THREE.Group;
  cushionGlowMesh: THREE.Mesh;
  cushionCoreMesh: THREE.Mesh;
  cushionGlowMaterial: THREE.MeshBasicMaterial;
  cushionCoreMaterial: THREE.MeshBasicMaterial;
  airflowGroup: THREE.Group;
  interactiveMeshes: THREE.Object3D[];
  labelAnchors: Record<PartId, THREE.Object3D>;
  highlightPart: (partId: PartId | null) => void;
  update: (params: {
    dt: number;
    elapsed: number;
    liftPower: number;
    thrustPower: number;
    deltaPRatio: number;
    hoverHeightM: number;
    velocityMs: number;
    pitchRad: number;
    rollRad: number;
    isCutaway: boolean;
    surfaceType: SurfaceType;
  }) => void;
  dispose: () => void;
}

// Reusable scratch objects (zero GC inside animation loop)
const _dummy = new THREE.Object3D();
const _pos = new THREE.Vector3();
const _tan = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();
const _color = new THREE.Color();

function createArrowGeometry(): THREE.BufferGeometry {
  const shaft = new THREE.CylinderGeometry(0.036, 0.036, 0.24, 10);
  shaft.translate(0, -0.06, 0);
  const head = new THREE.ConeGeometry(0.088, 0.2, 12);
  head.translate(0, 0.14, 0);
  const merged = mergeGeometries([shaft, head]);
  shaft.dispose();
  head.dispose();
  if (!merged) {
    return new THREE.ConeGeometry(0.08, 0.28, 12);
  }
  return merged;
}

function createSkirtWallProfileShape(side: 1 | -1): THREE.Shape {
  // Cross-section of one side of the dark-navy flexible skirt bag (matching Hình 16.12)
  const s = side;
  const shape = new THREE.Shape();
  // Outer curve from upper deck lip down to bottom curl
  shape.moveTo(s * 2.08, 1.52);
  shape.bezierCurveTo(s * 2.55, 1.44, s * 2.68, 1.05, s * 2.62, 0.62);
  shape.bezierCurveTo(s * 2.55, 0.22, s * 2.34, 0.02, s * 2.04, 0.02);
  shape.lineTo(s * 1.78, 0.12);
  // Inner lip curling back up to form the internal air duct channel around the buoyancy tank
  shape.lineTo(s * 1.84, 0.24);
  shape.lineTo(s * 2.08, 0.18);
  shape.bezierCurveTo(s * 2.26, 0.2, s * 2.36, 0.36, s * 2.38, 0.64);
  shape.bezierCurveTo(s * 2.4, 0.98, s * 2.3, 1.28, s * 1.98, 1.38);
  shape.closePath();
  return shape;
}

function createUpperPlenumShellShape(): THREE.Shape {
  // Upper arched canopy housing with open central intake throat (x = -0.78..+0.78)
  const shape = new THREE.Shape();
  // Left side shell from intake wall to outer skirt attachment
  shape.moveTo(-2.12, 1.48);
  shape.bezierCurveTo(-1.95, 1.86, -1.35, 1.94, -0.82, 1.94);
  shape.lineTo(-0.82, 2.48);
  shape.lineTo(-0.68, 2.48);
  shape.lineTo(-0.68, 1.76);
  shape.bezierCurveTo(-1.26, 1.76, -1.78, 1.66, -1.96, 1.38);
  shape.closePath();
  return shape;
}

function createBuoyancyTankShape(): THREE.Shape {
  // Rounded horizontal oblong core matching Hình 16.12 "Thùng phao"
  const w = 1.64;
  const yBot = 0.56;
  const yTop = 1.24;
  const r = (yTop - yBot) * 0.5; // 0.34
  const yMid = (yBot + yTop) * 0.5; // 0.90

  const shape = new THREE.Shape();
  shape.moveTo(-w + r, yBot);
  shape.lineTo(w - r, yBot);
  shape.absarc(w - r, yMid, r, -Math.PI / 2, Math.PI / 2, false);
  shape.lineTo(-w + r, yTop);
  shape.absarc(-w + r, yMid, r, Math.PI / 2, (Math.PI * 3) / 2, false);
  shape.closePath();
  return shape;
}

function createPropellerBladeGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.045, 0.08);
  shape.bezierCurveTo(-0.14, 0.32, -0.15, 0.68, -0.075, 0.92);
  shape.quadraticCurveTo(0, 0.99, 0.075, 0.92);
  shape.bezierCurveTo(0.14, 0.68, 0.12, 0.32, 0.045, 0.08);
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.024,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.008,
    bevelThickness: 0.008,
  });
  geom.translate(0, 0, -0.012);
  return geom;
}

function createPropellerTipGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.11, 0.72);
  shape.bezierCurveTo(-0.115, 0.82, -0.095, 0.91, -0.068, 0.945);
  shape.quadraticCurveTo(0, 1.005, 0.068, 0.945);
  shape.bezierCurveTo(0.095, 0.91, 0.11, 0.82, 0.105, 0.72);
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.028,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.006,
    bevelThickness: 0.006,
  });
  geom.translate(0, 0, -0.014);
  return geom;
}

export function buildHovercraft(
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean
): HovercraftRig {
  const root = new THREE.Group();
  root.name = 'HovercraftBody';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const interactiveMeshes: THREE.Object3D[] = [];
  const partMaterialsMap: Record<PartId, THREE.MeshStandardMaterial[]> = {
    intake: [],
    liftFan: [],
    buoyancyTank: [],
    airCushion: [],
    propellers: [],
  };

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const tagInteractive = (obj: THREE.Object3D, partId: PartId) => {
    obj.userData.partId = partId;
    interactiveMeshes.push(obj);
  };

  // --- Shared Calibrated PBR Materials (distinct roughness/metalness per part) ---
  const skirtMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e4068,
      map: textures.skirtRubberMap,
      roughness: 0.82,
      metalness: 0.04,
      side: THREE.DoubleSide,
    })
  );
  partMaterialsMap.airCushion.push(skirtMat);

  const hullWhiteMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf4f8fc,
      map: textures.hullPanelMap,
      roughness: 0.3,
      metalness: 0.15,
    })
  );

  const hullAccentBlueMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0284c7,
      roughness: 0.34,
      metalness: 0.22,
    })
  );

  const intakeDuctMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xdbeafe,
      roughness: 0.36,
      metalness: 0.24,
      side: THREE.DoubleSide,
    })
  );
  partMaterialsMap.intake.push(intakeDuctMat);

  const buoyancyTankMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe6f2fb,
      map: textures.hullPanelMap,
      roughness: 0.32,
      metalness: 0.12,
    })
  );
  partMaterialsMap.buoyancyTank.push(buoyancyTankMat);

  const cutFaceMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd6e6f5,
      map: textures.cutSectionHatchMap,
      roughness: 0.55,
      metalness: 0.08,
    })
  );

  const metalDarkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.32,
      metalness: 0.78,
    })
  );

  const metalBrushedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.22,
      metalness: 0.86,
    })
  );

  const liftBladeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      roughness: 0.26,
      metalness: 0.65,
    })
  );
  partMaterialsMap.liftFan.push(liftBladeMat);

  const propBladeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7dd3fc, // Pale sky-blue matching Hình 16.12
      roughness: 0.28,
      metalness: 0.35,
    })
  );
  partMaterialsMap.propellers.push(propBladeMat);

  const propTipPinkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf472b6, // Distinctive pink tip matching Hình 16.12
      roughness: 0.32,
      metalness: 0.2,
    })
  );
  partMaterialsMap.propellers.push(propTipPinkMat);

  const pylonMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.36,
      metalness: 0.52,
    })
  );
  partMaterialsMap.propellers.push(pylonMat);

  const glassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xbae6fd,
      roughness: 0.08,
      metalness: 0.05,
      transmission: isSoftwareGl ? 0 : 0.72,
      transparent: true,
      opacity: isSoftwareGl ? 0.55 : 0.92,
      ior: 1.5,
      thickness: 0.4,
      clearcoat: 1.0,
      depthWrite: false,
    })
  );

  // =========================================================================
  // 1. REAR HALF (ALWAYS SOLID, Z = 0.0 to +2.85) — Shows exact Hình 16.12 at Z=0
  // =========================================================================
  const rearHalfLength = 2.65;

  // 1a. Left & Right Curved Skirt Walls (extruded from z=0 to z=+2.65)
  const leftSkirtGeo = trackGeo(
    new THREE.ExtrudeGeometry(createSkirtWallProfileShape(-1), {
      depth: rearHalfLength,
      bevelEnabled: false,
      curveSegments: 20,
    })
  );
  const leftSkirtMesh = new THREE.Mesh(leftSkirtGeo, skirtMat);
  leftSkirtMesh.castShadow = true;
  leftSkirtMesh.receiveShadow = true;
  tagInteractive(leftSkirtMesh, 'airCushion');
  root.add(leftSkirtMesh);

  const rightSkirtGeo = trackGeo(
    new THREE.ExtrudeGeometry(createSkirtWallProfileShape(1), {
      depth: rearHalfLength,
      bevelEnabled: false,
      curveSegments: 20,
    })
  );
  const rightSkirtMesh = new THREE.Mesh(rightSkirtGeo, skirtMat);
  rightSkirtMesh.castShadow = true;
  rightSkirtMesh.receiveShadow = true;
  tagInteractive(rightSkirtMesh, 'airCushion');
  root.add(rightSkirtMesh);

  // Curved rear stern closure of the skirt (rounded stern wall wrapping behind at z = +2.65)
  const sternSkirtPoints = [
    new THREE.Vector2(1.85, 0.14),
    new THREE.Vector2(2.08, 0.02),
    new THREE.Vector2(2.44, 0.25),
    new THREE.Vector2(2.62, 0.78),
    new THREE.Vector2(2.48, 1.3),
    new THREE.Vector2(2.12, 1.52),
  ];
  const sternSkirtGeo = trackGeo(
    new THREE.LatheGeometry(sternSkirtPoints, 28, -Math.PI / 2, Math.PI)
  );
  sternSkirtGeo.scale(1.0, 1.0, 0.56);
  sternSkirtGeo.translate(0, 0, rearHalfLength);
  const sternSkirtMesh = new THREE.Mesh(sternSkirtGeo, skirtMat);
  sternSkirtMesh.castShadow = true;
  sternSkirtMesh.receiveShadow = true;
  tagInteractive(sternSkirtMesh, 'airCushion');
  root.add(sternSkirtMesh);

  // 1b. Buoyancy Tank ("Thùng phao") — Rear Half (z = 0 to +2.45)
  const tankGeo = trackGeo(
    new THREE.ExtrudeGeometry(createBuoyancyTankShape(), {
      depth: 2.35,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.03,
      bevelSegments: 3,
      curveSegments: 20,
    })
  );
  const buoyancyTankMesh = new THREE.Mesh(tankGeo, buoyancyTankMat);
  buoyancyTankMesh.castShadow = true;
  buoyancyTankMesh.receiveShadow = true;
  tagInteractive(buoyancyTankMesh, 'buoyancyTank');
  root.add(buoyancyTankMesh);

  // Subtle bulkhead trim band on buoyancy tank
  const tankAccentStripe = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.65, 0.1, 2.38)),
    hullAccentBlueMat
  );
  tankAccentStripe.position.set(0, 0.9, 1.19);
  root.add(tankAccentStripe);

  // 1c. Upper Plenum Deck & Arched Side Walls (Left + Right rear half)
  const leftPlenumShape = createUpperPlenumShellShape();
  const leftPlenumGeo = trackGeo(
    new THREE.ExtrudeGeometry(leftPlenumShape, {
      depth: rearHalfLength,
      bevelEnabled: false,
      curveSegments: 16,
    })
  );
  const leftPlenumMesh = new THREE.Mesh(leftPlenumGeo, hullWhiteMat);
  leftPlenumMesh.castShadow = true;
  leftPlenumMesh.receiveShadow = true;
  root.add(leftPlenumMesh);

  const rightPlenumMesh = new THREE.Mesh(leftPlenumGeo, hullWhiteMat);
  rightPlenumMesh.scale.x = -1;
  rightPlenumMesh.castShadow = true;
  rightPlenumMesh.receiveShadow = true;
  root.add(rightPlenumMesh);

  // Rear deck platform behind intake duct (z = +0.72 to +2.65)
  const rearDeckGeo = trackGeo(new THREE.BoxGeometry(4.18, 0.18, 1.98));
  const rearDeckMesh = new THREE.Mesh(rearDeckGeo, hullWhiteMat);
  rearDeckMesh.position.set(0, 1.58, 1.66);
  rearDeckMesh.castShadow = true;
  rearDeckMesh.receiveShadow = true;
  root.add(rearDeckMesh);

  // Rounded stern deck cap
  const sternDeckCap = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(2.08, 2.12, 0.24, 28, 1, false, -Math.PI / 2, Math.PI)),
    hullWhiteMat
  );
  sternDeckCap.scale.set(1, 1, 0.56);
  sternDeckCap.position.set(0, 1.56, rearHalfLength);
  sternDeckCap.castShadow = true;
  sternDeckCap.receiveShadow = true;
  root.add(sternDeckCap);

  // Blue marine rub-rail along rear deck sides
  const sideRailGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.14, rearHalfLength));
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(sideRailGeo, hullAccentBlueMat);
    rail.position.set(side * 2.12, 1.55, rearHalfLength * 0.5);
    root.add(rail);
  }

  // 1d. Central Vertical Air Intake Duct ("Không khí" họng hút) — Rear Half open cylinder
  const intakeRearWallGeo = trackGeo(
    new THREE.CylinderGeometry(0.84, 0.84, 0.78, 28, 1, true, -Math.PI / 2, Math.PI)
  );
  const intakeRearWall = new THREE.Mesh(intakeRearWallGeo, intakeDuctMat);
  intakeRearWall.position.set(0, 2.12, 0);
  intakeRearWall.castShadow = true;
  tagInteractive(intakeRearWall, 'intake');
  root.add(intakeRearWall);

  // Upper flared intake lip (rear half)
  const intakeRearLipGeo = trackGeo(
    new THREE.TorusGeometry(0.84, 0.065, 12, 28, Math.PI)
  );
  const intakeRearLip = new THREE.Mesh(intakeRearLipGeo, hullAccentBlueMat);
  intakeRearLip.rotation.x = Math.PI / 2;
  intakeRearLip.position.set(0, 2.51, 0);
  tagInteractive(intakeRearLip, 'intake');
  root.add(intakeRearLip);

  // Invisible hit proxy inside top intake opening for easy clicking on "Không khí"
  const intakeHitProxy = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.82, 0.82, 0.9, 16)),
    trackMat(new THREE.MeshBasicMaterial({ visible: false }))
  );
  intakeHitProxy.position.set(0, 2.65, 0);
  tagInteractive(intakeHitProxy, 'intake');
  root.add(intakeHitProxy);

  // =========================================================================
  // 2. CENTRAL LIFT FAN ("Quạt bơm khí") — Horizontal rotor right below intake
  // =========================================================================
  const liftFanGroup = new THREE.Group();
  liftFanGroup.position.set(0, 1.82, 0);
  root.add(liftFanGroup);

  // Stator mounting struts (crossbeam visible in cutaway)
  const statorBar = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.56, 0.06, 0.14)),
    metalDarkMat
  );
  statorBar.position.set(0, -0.1, 0.06);
  liftFanGroup.add(statorBar);

  // Central drive motor cylinder underneath fan hub
  const motorCore = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.22, 0.26, 0.32, 20)),
    metalDarkMat
  );
  motorCore.position.set(0, -0.14, 0);
  tagInteractive(motorCore, 'liftFan');
  liftFanGroup.add(motorCore);

  // Spinning rotor
  const liftFanRotor = new THREE.Group();
  liftFanGroup.add(liftFanRotor);

  const hubSpinner = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.06, 0.22, 0.24, 20)),
    metalBrushedMat
  );
  hubSpinner.position.set(0, 0.08, 0);
  tagInteractive(hubSpinner, 'liftFan');
  liftFanRotor.add(hubSpinner);

  // 8 pitched axial impeller blades
  const liftBladeGeo = trackGeo(new THREE.BoxGeometry(0.56, 0.025, 0.18));
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const holder = new THREE.Group();
    holder.rotation.y = angle;
    const blade = new THREE.Mesh(liftBladeGeo, liftBladeMat);
    blade.position.set(0.45, 0, 0);
    blade.rotation.x = 0.42; // Aerodynamic pitch angle
    blade.castShadow = true;
    tagInteractive(blade, 'liftFan');
    holder.add(blade);
    liftFanRotor.add(holder);
  }

  // Outer fan shroud ring (rear half + full subtle ring)
  const fanRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.76, 0.032, 10, 32)),
    metalBrushedMat
  );
  fanRing.rotation.x = Math.PI / 2;
  tagInteractive(fanRing, 'liftFan');
  liftFanGroup.add(fanRing);

  // =========================================================================
  // 3. TWIN REAR THRUST PROPELLERS ("Cánh quạt") — Symmetrical left & right
  // =========================================================================
  const bladeGeo = trackGeo(createPropellerBladeGeometry());
  const tipGeo = trackGeo(createPropellerTipGeometry());

  const createThrustUnit = (side: -1 | 1): THREE.Group => {
    const unit = new THREE.Group();
    unit.position.set(side * 1.48, 1.62, 1.85);

    // Aerodynamic vertical pylon strut
    const pylonShape = new THREE.Shape();
    pylonShape.moveTo(-0.12, 0);
    pylonShape.lineTo(0.12, 0);
    pylonShape.lineTo(0.08, 1.12);
    pylonShape.lineTo(-0.08, 1.12);
    pylonShape.closePath();

    const pylonGeo = trackGeo(
      new THREE.ExtrudeGeometry(pylonShape, {
        depth: 0.42,
        bevelEnabled: true,
        bevelSegments: 2,
        bevelSize: 0.02,
        bevelThickness: 0.02,
      })
    );
    pylonGeo.translate(0, 0, -0.21);
    const pylon = new THREE.Mesh(pylonGeo, pylonMat);
    pylon.castShadow = true;
    tagInteractive(pylon, 'propellers');
    unit.add(pylon);

    // Base collar flange on deck
    const collar = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.24, 0.28, 0.14, 16)),
      metalDarkMat
    );
    collar.position.set(0, 0.05, 0);
    unit.add(collar);

    // Engine nacelle pod at top of pylon
    const nacelle = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.17, 0.15, 0.68, 20)),
      metalDarkMat
    );
    nacelle.rotation.x = Math.PI / 2;
    nacelle.position.set(0, 1.14, 0);
    nacelle.castShadow = true;
    tagInteractive(nacelle, 'propellers');
    unit.add(nacelle);

    // Front streamlined nosecone
    const frontCap = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.17, 16, 12)),
      metalBrushedMat
    );
    frontCap.position.set(0, 1.14, -0.34);
    unit.add(frontCap);

    // Slim brushed protective ring behind/around propeller
    const guardRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(1.06, 0.028, 10, 36)),
      metalBrushedMat
    );
    guardRing.position.set(0, 1.14, 0.02);
    unit.add(guardRing);

    // 4-blade propeller rotor (sky-blue blades with pink tips — Hình 16.12)
    const rotor = new THREE.Group();
    rotor.position.set(0, 1.14, -0.14);
    unit.add(rotor);

    const spinner = new THREE.Mesh(
      trackGeo(new THREE.ConeGeometry(0.14, 0.28, 18)),
      metalBrushedMat
    );
    spinner.rotation.x = -Math.PI / 2;
    spinner.position.set(0, 0, -0.1);
    tagInteractive(spinner, 'propellers');
    rotor.add(spinner);

    for (let b = 0; b < 4; b++) {
      const bHolder = new THREE.Group();
      bHolder.rotation.z = (b * Math.PI) / 2 + Math.PI / 4;

      const blade = new THREE.Mesh(bladeGeo, propBladeMat);
      blade.rotation.y = side * 0.24; // Blade aerodynamic twist
      blade.castShadow = true;
      tagInteractive(blade, 'propellers');
      bHolder.add(blade);

      const tip = new THREE.Mesh(tipGeo, propTipPinkMat);
      tip.rotation.y = side * 0.24;
      tagInteractive(tip, 'propellers');
      bHolder.add(tip);

      rotor.add(bHolder);
    }

    root.add(unit);
    return rotor;
  };

  const leftPropellerRotor = createThrustUnit(-1);
  const rightPropellerRotor = createThrustUnit(1);

  // =========================================================================
  // 4. CUT-SECTION CAPS (Clean architectural hatch rim on Z = -0.005 when Cutaway ON)
  // =========================================================================
  const cutSectionCapsGroup = new THREE.Group();
  root.add(cutSectionCapsGroup);

  const tankCutFace = new THREE.Mesh(
    trackGeo(new THREE.ShapeGeometry(createBuoyancyTankShape(), 20)),
    cutFaceMat
  );
  tankCutFace.position.set(0, 0, -0.042);
  tankCutFace.rotation.y = Math.PI; // face -Z
  tagInteractive(tankCutFace, 'buoyancyTank');
  cutSectionCapsGroup.add(tankCutFace);

  // Subtle internal structural divider lines on the buoyancy tank cutaway face
  const ribLineMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x94a3b8 }));
  for (const rx of [-0.82, 0, 0.82]) {
    const rib = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.035, 0.56, 0.015)), ribLineMat);
    rib.position.set(rx, 0.9, -0.048);
    cutSectionCapsGroup.add(rib);
  }

  // =========================================================================
  // 5. FRONT HALF HULL & COCKPIT (Hidden in Cutaway Mode, Visible in Full 3D Mode)
  // =========================================================================
  const cutawayFrontGroup = new THREE.Group();
  cutawayFrontGroup.name = 'CutawayFrontHalf';
  root.add(cutawayFrontGroup);

  const frontHalfLength = 2.05;

  // Front half left & right skirts (z = -2.05 to 0)
  const frontLeftSkirtGeo = trackGeo(
    new THREE.ExtrudeGeometry(createSkirtWallProfileShape(-1), {
      depth: frontHalfLength,
      bevelEnabled: false,
      curveSegments: 20,
    })
  );
  frontLeftSkirtGeo.translate(0, 0, -frontHalfLength);
  const frontLeftSkirt = new THREE.Mesh(frontLeftSkirtGeo, skirtMat);
  frontLeftSkirt.castShadow = true;
  frontLeftSkirt.receiveShadow = true;
  cutawayFrontGroup.add(frontLeftSkirt);

  const frontRightSkirtGeo = trackGeo(
    new THREE.ExtrudeGeometry(createSkirtWallProfileShape(1), {
      depth: frontHalfLength,
      bevelEnabled: false,
      curveSegments: 20,
    })
  );
  frontRightSkirtGeo.translate(0, 0, -frontHalfLength);
  const frontRightSkirt = new THREE.Mesh(frontRightSkirtGeo, skirtMat);
  frontRightSkirt.castShadow = true;
  frontRightSkirt.receiveShadow = true;
  cutawayFrontGroup.add(frontRightSkirt);

  // Rounded bow skirt wrapping forward at z = -2.05
  const bowSkirtGeo = trackGeo(
    new THREE.LatheGeometry(sternSkirtPoints, 28, Math.PI / 2, Math.PI)
  );
  bowSkirtGeo.scale(1.0, 1.0, 0.72);
  bowSkirtGeo.translate(0, 0, -frontHalfLength);
  const bowSkirtMesh = new THREE.Mesh(bowSkirtGeo, skirtMat);
  bowSkirtMesh.castShadow = true;
  bowSkirtMesh.receiveShadow = true;
  cutawayFrontGroup.add(bowSkirtMesh);

  // Front buoyancy tank half
  const frontTankGeo = trackGeo(
    new THREE.ExtrudeGeometry(createBuoyancyTankShape(), {
      depth: frontHalfLength - 0.1,
      bevelEnabled: false,
      curveSegments: 16,
    })
  );
  frontTankGeo.translate(0, 0, -(frontHalfLength - 0.1));
  const frontTankMesh = new THREE.Mesh(frontTankGeo, buoyancyTankMat);
  cutawayFrontGroup.add(frontTankMesh);

  // Front upper plenum & deck
  const frontLeftPlenumGeo = trackGeo(
    new THREE.ExtrudeGeometry(leftPlenumShape, {
      depth: frontHalfLength,
      bevelEnabled: false,
      curveSegments: 16,
    })
  );
  frontLeftPlenumGeo.translate(0, 0, -frontHalfLength);
  const frontLeftPlenum = new THREE.Mesh(frontLeftPlenumGeo, hullWhiteMat);
  frontLeftPlenum.castShadow = true;
  frontLeftPlenum.receiveShadow = true;
  cutawayFrontGroup.add(frontLeftPlenum);

  const frontRightPlenum = new THREE.Mesh(frontLeftPlenumGeo, hullWhiteMat);
  frontRightPlenum.scale.x = -1;
  frontRightPlenum.castShadow = true;
  frontRightPlenum.receiveShadow = true;
  cutawayFrontGroup.add(frontRightPlenum);

  // Forward deck slab
  const frontDeckSlab = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(4.18, 0.22, frontHalfLength)),
    hullWhiteMat
  );
  frontDeckSlab.position.set(0, 1.56, -frontHalfLength * 0.5);
  frontDeckSlab.castShadow = true;
  frontDeckSlab.receiveShadow = true;
  cutawayFrontGroup.add(frontDeckSlab);

  // Rounded bow deck nose
  const bowDeckCap = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(2.08, 2.12, 0.24, 28, 1, false, Math.PI / 2, Math.PI)),
    hullWhiteMat
  );
  bowDeckCap.scale.set(1, 1, 0.72);
  bowDeckCap.position.set(0, 1.56, -frontHalfLength);
  bowDeckCap.castShadow = true;
  bowDeckCap.receiveShadow = true;
  cutawayFrontGroup.add(bowDeckCap);

  // Front half of central intake cylinder + lip
  const intakeFrontWall = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.84, 0.84, 0.78, 28, 1, true, Math.PI / 2, Math.PI)),
    intakeDuctMat
  );
  intakeFrontWall.position.set(0, 2.12, 0);
  cutawayFrontGroup.add(intakeFrontWall);

  const intakeFrontLip = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.84, 0.065, 12, 28, Math.PI)),
    hullAccentBlueMat
  );
  intakeFrontLip.rotation.x = Math.PI / 2;
  intakeFrontLip.rotation.z = Math.PI;
  intakeFrontLip.position.set(0, 2.51, 0);
  cutawayFrontGroup.add(intakeFrontLip);

  // Forward Pilot Cabin (Khoang lái) sitting cleanly ahead of the central intake
  const cabinBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.05, 0.72, 1.48)),
    hullWhiteMat
  );
  cabinBase.position.set(0, 2.02, -1.62);
  cabinBase.castShadow = true;
  cutawayFrontGroup.add(cabinBase);

  // Cabin sloped glass windshield
  const windshield = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.94, 0.52, 0.92)),
    glassMat
  );
  windshield.position.set(0, 2.14, -2.18);
  windshield.rotation.x = -0.45;
  windshield.renderOrder = 6;
  cutawayFrontGroup.add(windshield);

  // Cabin roof cap + blue accent stripe + small radar dome
  const cabinRoof = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.12, 0.1, 1.46)),
    hullAccentBlueMat
  );
  cabinRoof.position.set(0, 2.42, -1.56);
  cabinRoof.castShadow = true;
  cutawayFrontGroup.add(cabinRoof);

  const radarPost = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.05, 0.07, 0.34, 12)),
    metalDarkMat
  );
  radarPost.position.set(0, 2.62, -1.38);
  cutawayFrontGroup.add(radarPost);

  const radarBar = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.56, 0.06, 0.1)),
    hullWhiteMat
  );
  radarBar.position.set(0, 2.79, -1.38);
  cutawayFrontGroup.add(radarBar);

  // Port (red) & Starboard (green) navigation lights on bow
  const portLight = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.07, 10, 10)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 0.7 }))
  );
  portLight.position.set(-1.68, 1.72, -2.15);
  cutawayFrontGroup.add(portLight);

  const stbdLight = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.07, 10, 10)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x22c55e, emissiveIntensity: 0.7 }))
  );
  stbdLight.position.set(1.68, 1.72, -2.15);
  cutawayFrontGroup.add(stbdLight);

  // =========================================================================
  // 6. AIR CUSHION PRESSURIZED VOLUME ("Đệm khí")
  // =========================================================================
  const cushionVolumeGroup = new THREE.Group();
  root.add(cushionVolumeGroup);

  const cushionGlowMaterial = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.06,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );

  const cushionCoreMaterial = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.04,
      depthWrite: false,
    })
  );

  const cushionGlowMesh = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(3.75, 0.5, 2.45)),
    cushionGlowMaterial
  );
  cushionGlowMesh.position.set(0, 0.28, 1.18);
  cushionGlowMesh.renderOrder = 3;
  tagInteractive(cushionGlowMesh, 'airCushion');
  cushionVolumeGroup.add(cushionGlowMesh);

  // Inner bright pressurized core right at the cutaway cavity
  const cushionCoreMesh = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(3.65, 0.48)),
    cushionCoreMaterial
  );
  cushionCoreMesh.position.set(0, 0.29, -0.02);
  cushionCoreMesh.rotation.y = Math.PI;
  cushionCoreMesh.renderOrder = 4;
  cushionVolumeGroup.add(cushionCoreMesh);

  // =========================================================================
  // 7. ANIMATED 3D AIRFLOW STREAMS (Exact Hình 16.12 Trajectory)
  // =========================================================================
  const airflowGroup = new THREE.Group();
  root.add(airflowGroup);

  // Build exact Catmull-Rom paths on the cutaway plane (z = -0.1)
  const intakeCurveLeft = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.26, 3.55, -0.08),
    new THREE.Vector3(-0.24, 2.85, -0.08),
    new THREE.Vector3(-0.22, 2.15, -0.08),
    new THREE.Vector3(-0.24, 1.72, -0.08),
  ]);

  const intakeCurveRight = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.26, 3.55, -0.08),
    new THREE.Vector3(0.24, 2.85, -0.08),
    new THREE.Vector3(0.22, 2.15, -0.08),
    new THREE.Vector3(0.24, 1.72, -0.08),
  ]);

  const leftPlenumCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.25, 1.66, -0.12),
    new THREE.Vector3(-1.12, 1.54, -0.12),
    new THREE.Vector3(-1.92, 1.32, -0.12),
    new THREE.Vector3(-2.2, 0.85, -0.12),
    new THREE.Vector3(-2.14, 0.34, -0.12),
    new THREE.Vector3(-1.62, 0.22, -0.12),
    new THREE.Vector3(-0.78, 0.25, -0.12),
    new THREE.Vector3(-0.18, 0.36, -0.12),
  ]);

  const rightPlenumCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.25, 1.66, -0.12),
    new THREE.Vector3(1.12, 1.54, -0.12),
    new THREE.Vector3(1.92, 1.32, -0.12),
    new THREE.Vector3(2.2, 0.85, -0.12),
    new THREE.Vector3(2.14, 0.34, -0.12),
    new THREE.Vector3(1.62, 0.22, -0.12),
    new THREE.Vector3(0.78, 0.25, -0.12),
    new THREE.Vector3(0.18, 0.36, -0.12),
  ]);

  const leftSlipstreamCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-1.48, 2.76, 2.05),
    new THREE.Vector3(-1.48, 2.74, 3.25),
    new THREE.Vector3(-1.48, 2.68, 4.65),
  ]);

  const rightSlipstreamCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(1.48, 2.76, 2.05),
    new THREE.Vector3(1.48, 2.74, 3.25),
    new THREE.Vector3(1.48, 2.68, 4.65),
  ]);

  // Subtle schematic guide tubes on the cutaway plane so path is legible even at low RPM
  const guideTubeMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x0284c7,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    })
  );
  const guideCurves = [intakeCurveLeft, intakeCurveRight, leftPlenumCurve, rightPlenumCurve];
  const guideMeshes: THREE.Mesh[] = [];
  for (const curve of guideCurves) {
    const tGeo = trackGeo(new THREE.TubeGeometry(curve, 32, 0.016, 6, false));
    const tMesh = new THREE.Mesh(tGeo, guideTubeMat);
    airflowGroup.add(tMesh);
    guideMeshes.push(tMesh);
  }

  // Instanced 3D Airflow Arrows (Lift system: 28 arrows)
  const liftArrowCount = 28;
  const arrowGeo = trackGeo(createArrowGeometry());
  const liftArrowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0284c7,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.45,
      roughness: 0.25,
      metalness: 0.1,
    })
  );
  const liftArrowsInstanced = new THREE.InstancedMesh(arrowGeo, liftArrowMat, liftArrowCount);
  liftArrowsInstanced.frustumCulled = false;
  airflowGroup.add(liftArrowsInstanced);

  interface ArrowBinding {
    curve: THREE.CatmullRomCurve3;
    offset: number;
    kind: 'intake' | 'plenum';
  }
  const liftBindings: ArrowBinding[] = [];
  // 4 arrows each on intake left/right, 10 arrows each on plenum left/right
  for (let i = 0; i < 4; i++) {
    liftBindings.push({ curve: intakeCurveLeft, offset: i / 4, kind: 'intake' });
    liftBindings.push({ curve: intakeCurveRight, offset: (i + 0.5) / 4, kind: 'intake' });
  }
  for (let i = 0; i < 10; i++) {
    liftBindings.push({ curve: leftPlenumCurve, offset: i / 10, kind: 'plenum' });
    liftBindings.push({ curve: rightPlenumCurve, offset: (i + 0.5) / 10, kind: 'plenum' });
  }

  // Instanced 3D Slipstream Arrows (Rear Thrust Propellers: 14 arrows)
  const thrustArrowCount = 14;
  const thrustArrowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf43f5e,
      emissive: 0xf472b6,
      emissiveIntensity: 0.4,
      roughness: 0.3,
      metalness: 0.1,
    })
  );
  const thrustArrowsInstanced = new THREE.InstancedMesh(
    arrowGeo,
    thrustArrowMat,
    thrustArrowCount
  );
  thrustArrowsInstanced.frustumCulled = false;
  root.add(thrustArrowsInstanced);

  // =========================================================================
  // 8. SKIRT RIM ESCAPING AIR SPRAY / DUST PARTICLES (InstancedMesh)
  // =========================================================================
  const sprayCount = 64;
  const sprayGeo = trackGeo(new THREE.PlaneGeometry(0.45, 0.45));
  const sprayMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: textures.mistSpriteMap,
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  const sprayInstanced = new THREE.InstancedMesh(sprayGeo, sprayMat, sprayCount);
  sprayInstanced.frustumCulled = false;
  sprayInstanced.renderOrder = 5;
  root.add(sprayInstanced);

  const spraySeeds = Array.from({ length: sprayCount }, (_, i) => ({
    angle: (i / sprayCount) * Math.PI * 2,
    phase: Math.random(),
    speed: 0.65 + Math.random() * 0.7,
    jitter: (Math.random() - 0.5) * 0.35,
  }));

  // =========================================================================
  // 9. ANATOMICAL 3D ANCHORS FOR TEXTBOOK LABELS (Hình 16.12)
  // =========================================================================
  const createAnchor = (x: number, y: number, z: number): THREE.Object3D => {
    const anchor = new THREE.Object3D();
    anchor.position.set(x, y, z);
    root.add(anchor);
    return anchor;
  };

  const labelAnchors: Record<PartId, THREE.Object3D> = {
    intake: createAnchor(0, 3.35, -0.05),
    liftFan: createAnchor(0, 1.88, -0.05),
    buoyancyTank: createAnchor(0, 0.92, -0.08),
    airCushion: createAnchor(0, 0.28, -0.08),
    propellers: createAnchor(1.55, 3.25, 1.75),
  };

  // Highlight state for clicking parts
  let highlightedPart: PartId | null = null;
  const highlightPart = (partId: PartId | null) => {
    highlightedPart = partId;
    (Object.keys(partMaterialsMap) as PartId[]).forEach((pid) => {
      const active = pid === highlightedPart;
      partMaterialsMap[pid].forEach((mat) => {
        mat.emissive.setHex(active ? 0x0284c7 : 0x000000);
        mat.emissiveIntensity = active ? 0.32 : 0;
      });
    });
  };

  // Internal animation accumulators
  let liftFlowPhase = 0;
  let thrustFlowPhase = 0;
  let cutawayBlend = 1; // 1 = cutaway active, 0 = full hull

  const update: HovercraftRig['update'] = ({
    dt,
    elapsed,
    liftPower,
    thrustPower,
    deltaPRatio,
    hoverHeightM,
    velocityMs,
    pitchRad,
    rollRad,
    isCutaway,
    surfaceType,
  }) => {
    // 1. Vertical hover elevation + gentle aerodynamic cushion float
    // Visual lift scale: 0.35 m physical clearance maps to 0.58 scene units for unmistakable visibility
    const bob = hoverHeightM > 0.01 ? Math.sin(elapsed * 3.1) * 0.025 : 0;
    const visualY = (hoverHeightM / 0.35) * 0.58 + bob;
    root.position.y = Math.max(0, visualY);
    root.rotation.x = pitchRad;
    root.rotation.z = rollRad;

    // 2. Smooth cutaway transition
    const targetCutaway = isCutaway ? 1 : 0;
    cutawayBlend = THREE.MathUtils.damp(cutawayBlend, targetCutaway, 8.5, dt);
    cutawayFrontGroup.visible = cutawayBlend < 0.96;
    cutawayFrontGroup.position.z = -cutawayBlend * 1.45;
    cutawayFrontGroup.scale.setScalar(1 - cutawayBlend * 0.06);
    cutSectionCapsGroup.visible = cutawayBlend > 0.25;

    // Show internal airflow guides prominently in cutaway mode
    guideTubeMat.opacity = cutawayBlend * (0.14 + liftPower * 0.22);
    airflowGroup.visible = cutawayBlend > 0.15 || liftPower > 0.05;

    // 3. Spin central lift fan (Y axis) & twin rear propellers (Z axis)
    const liftRpmSpeed = liftPower * 24;
    liftFanRotor.rotation.y += liftRpmSpeed * dt;

    const thrustRpmSpeed = thrustPower * 28;
    leftPropellerRotor.rotation.z += thrustRpmSpeed * dt;
    rightPropellerRotor.rotation.z -= thrustRpmSpeed * dt; // counter-rotating for torque balance

    // 4. Air cushion pressurized glow
    const cushionPulse = 1 + Math.sin(elapsed * 7.5) * 0.08 * deltaPRatio;
    cushionGlowMaterial.opacity = (0.04 + deltaPRatio * 0.34) * cushionPulse;
    cushionCoreMaterial.opacity =
      cutawayBlend * (0.04 + deltaPRatio * 0.42) * cushionPulse;
    // Shift cushion hue subtly from cool pale blue to vivid pressurized sky-cyan
    _color.setHex(0x7dd3fc).lerp(new THREE.Color(0x0ea5e9), deltaPRatio);
    cushionGlowMaterial.color.copy(_color);

    // Stretch cushion glow downward slightly to bridge the hover gap visually
    const gapExtra = Math.max(0, visualY);
    cushionGlowMesh.scale.y = 1 + gapExtra * 1.4;
    cushionGlowMesh.position.y = 0.28 - gapExtra * 0.45;
    cushionCoreMesh.scale.y = 1 + gapExtra * 1.4;
    cushionCoreMesh.position.y = 0.29 - gapExtra * 0.45;

    // 5. Update 3D Airflow Arrows along exact Hình 16.12 trajectories
    const flowSpeed = liftPower > 0.01 ? 0.28 + liftPower * 1.15 : 0.06;
    liftFlowPhase = (liftFlowPhase + flowSpeed * dt) % 1;
    const arrowScaleBase =
      liftPower > 0.02
        ? (0.58 + liftPower * 0.48) * (cutawayBlend > 0.15 ? 1 : 0)
        : cutawayBlend > 0.5
          ? 0.46
          : 0;

    liftArrowMat.emissiveIntensity = 0.15 + deltaPRatio * 0.75;

    for (let i = 0; i < liftArrowCount; i++) {
      const binding = liftBindings[i];
      // When full hull is closed, only show intake arrows above the roof
      const showThis =
        cutawayBlend > 0.2 || (binding.kind === 'intake' && liftPower > 0.05);
      const t = (binding.offset + liftFlowPhase) % 1;
      binding.curve.getPointAt(t, _pos);
      binding.curve.getTangentAt(t, _tan).normalize();
      _quat.setFromUnitVectors(_up, _tan);

      const fadeEnds = Math.sin(t * Math.PI);
      const s = showThis
        ? (cutawayBlend > 0.2 ? arrowScaleBase : 0.72 * liftPower) *
          (0.65 + 0.35 * fadeEnds)
        : 0.0001;

      _dummy.position.copy(_pos);
      _dummy.quaternion.copy(_quat);
      _dummy.scale.setScalar(s);
      _dummy.updateMatrix();
      liftArrowsInstanced.setMatrixAt(i, _dummy.matrix);
    }
    liftArrowsInstanced.instanceMatrix.needsUpdate = true;

    // 6. Update Rear Propeller Slipstream Arrows
    thrustFlowPhase = (thrustFlowPhase + (0.4 + thrustPower * 1.8) * dt) % 1;
    for (let i = 0; i < thrustArrowCount; i++) {
      const isLeft = i < thrustArrowCount / 2;
      const idx = isLeft ? i : i - thrustArrowCount / 2;
      const curve = isLeft ? leftSlipstreamCurve : rightSlipstreamCurve;
      const t = (idx / (thrustArrowCount / 2) + thrustFlowPhase) % 1;
      curve.getPointAt(t, _pos);
      // Slight spiral dispersion around propeller wash
      const rad = 0.25 + t * 0.35;
      const spinAngle = idx * 1.7 + elapsed * 4.5 * (isLeft ? 1 : -1);
      _pos.x += Math.cos(spinAngle) * rad;
      _pos.y += Math.sin(spinAngle) * rad;
      curve.getTangentAt(t, _tan).normalize();
      _quat.setFromUnitVectors(_up, _tan);

      const s =
        thrustPower > 0.03
          ? (0.45 + thrustPower * 0.6) * Math.sin(t * Math.PI)
          : 0.0001;
      _dummy.position.copy(_pos);
      _dummy.quaternion.copy(_quat);
      _dummy.scale.setScalar(Math.max(0.0001, s));
      _dummy.updateMatrix();
      thrustArrowsInstanced.setMatrixAt(i, _dummy.matrix);
    }
    thrustArrowsInstanced.instanceMatrix.needsUpdate = true;

    // 7. Skirt Perimeter Spray (Water mist) / Dust (Land sand)
    sprayMat.color.setHex(surfaceType === 'water' ? 0xe0f2fe : 0xe7d2ad);
    const sprayActive = liftPower > 0.15;
    sprayInstanced.visible = sprayActive;
    if (sprayActive) {
      sprayMat.opacity = Math.min(0.65, 0.15 + liftPower * 0.38 + velocityMs * 0.008);
      for (let i = 0; i < sprayCount; i++) {
        const seed = spraySeeds[i];
        // Skip front arc when cutaway is active so it doesn't obscure the cross-section
        const a = seed.angle;
        const p = (seed.phase + elapsed * seed.speed * (0.7 + liftPower)) % 1;
        const rx = 2.25 + p * (0.75 + liftPower * 0.45);
        const rz = 2.45 + p * (0.85 + velocityMs * 0.08);
        const px = Math.cos(a) * rx;
        const pz = Math.sin(a) * rz + p * velocityMs * 0.12;

        const hideInFrontCut = cutawayBlend > 0.4 && pz < -0.15;
        const py = Math.max(0.04, -visualY + 0.08 + p * (0.32 + liftPower * 0.25));
        const sc = hideInFrontCut
          ? 0.0001
          : Math.sin(p * Math.PI) * (0.45 + liftPower * 0.75);

        _dummy.position.set(px, py, pz);
        _dummy.rotation.set(-Math.PI / 2 + 0.35, 0, a + elapsed);
        _dummy.scale.setScalar(Math.max(0.0001, sc));
        _dummy.updateMatrix();
        sprayInstanced.setMatrixAt(i, _dummy.matrix);
      }
      sprayInstanced.instanceMatrix.needsUpdate = true;
    }
  };

  const dispose = () => {
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
  };

  return {
    root,
    cutawayFrontGroup,
    cutSectionCapsGroup,
    liftFanRotor,
    leftPropellerRotor,
    rightPropellerRotor,
    cushionVolumeGroup,
    cushionGlowMesh,
    cushionCoreMesh,
    cushionGlowMaterial,
    cushionCoreMaterial,
    airflowGroup,
    interactiveMeshes,
    labelAnchors,
    highlightPart,
    update,
    dispose,
  };
}
