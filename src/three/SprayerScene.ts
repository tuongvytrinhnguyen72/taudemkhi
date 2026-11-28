import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SprayerAudioEngine } from '../audio/sprayerAudio';
import {
  createInitialSprayerState,
  MAX_PRESSURE_KPA,
  P0_KPA,
  resetSprayerState,
  stepSprayerPhysics,
  triggerSinglePumpStroke,
  type SprayerPhysicsState,
} from '../physics/sprayerPhysics';
import type {
  ProjectedPartLabel,
  SprayerControls,
  SprayerMetrics,
  SprayerPartId,
} from '../types/simulation';
import { buildLabEnvironment, type LabEnvironmentRig } from './buildEnvironment';
import { buildSprayer, type SprayerRig } from './buildSprayer';
import { createSprayerTextures, type SprayerTextureSet } from './proceduralTextures';

export interface SprayerSceneCallbacks {
  onMetrics: (metrics: SprayerMetrics) => void;
  onLabelsUpdate: (labels: ProjectedPartLabel[]) => void;
  onPartSelect: (partId: SprayerPartId | null) => void;
  onContextLost: (lost: boolean) => void;
}

const PART_IDS: SprayerPartId[] = [
  'pumpHandle',
  'piston',
  'cylinder',
  'waterTube',
  'valve',
  'nozzle',
];

const DEFAULT_CAM_POS = new THREE.Vector3(1.15, 3.35, 9.8);
const DEFAULT_CAM_TARGET = new THREE.Vector3(1.05, 2.35, 0);

// Zero-GC scratch objects
const _projVec = new THREE.Vector3();
const _rayMouse = new THREE.Vector2();
const _dragPlane = new THREE.Plane();
const _dragHit = new THREE.Vector3();
const _camDir = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class SprayerScene {
  private container: HTMLElement;
  private callbacks: SprayerSceneCallbacks;
  private controlsState: SprayerControls;
  private physicsState: SprayerPhysicsState;
  private isSoftwareGl: boolean;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private orbit: OrbitControls;
  private textures: SprayerTextureSet;
  private sprayer: SprayerRig;
  private labEnv: LabEnvironmentRig;
  private audio: SprayerAudioEngine;
  private raycaster: THREE.Raycaster;

  private cameraResetting = false;
  private frameId = 0;
  private disposed = false;
  private lastTimestamp = 0;
  private elapsed = 0;
  private lastMetricsEmit = 0;
  private lastHoverRaycast = 0;
  private projectedLabels: ProjectedPartLabel[];
  private resizeObserver: ResizeObserver;

  // Direct 3D manipulation state
  private activePointerId: number | null = null;
  private pointerDownClient = { x: 0, y: 0 };
  private dragStartWorldY = 0;
  private dragStartPumpPos = 0;

  constructor(
    container: HTMLElement,
    initialControls: SprayerControls,
    callbacks: SprayerSceneCallbacks
  ) {
    this.container = container;
    this.callbacks = callbacks;
    this.controlsState = { ...initialControls };
    this.physicsState = createInitialSprayerState();
    this.isSoftwareGl = detectSoftwareWebGL();
    this.audio = new SprayerAudioEngine();
    this.raycaster = new THREE.Raycaster();
    this.projectedLabels = PART_IDS.map((id) => ({ id, x: 0, y: 0, visible: false }));

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);

    // 1. Modern WebGLRenderer with Software-WebGL guard
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2)
    );
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    container.appendChild(this.renderer.domElement);

    // 2. Scene & RoomEnvironment PMREM studio reflections on every device
    this.scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = envTarget.texture;
    pmrem.dispose();

    // 3. Camera & OrbitControls
    this.camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 180);
    this.camera.position.copy(DEFAULT_CAM_POS);

    this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbit.enableDamping = !this.isSoftwareGl;
    this.orbit.dampingFactor = 0.065;
    this.orbit.target.copy(DEFAULT_CAM_TARGET);
    this.orbit.minDistance = 4.6;
    this.orbit.maxDistance = 17.5;
    this.orbit.minPolarAngle = 0.18;
    this.orbit.maxPolarAngle = Math.PI / 2 - 0.04;
    this.orbit.enablePan = true;
    this.orbit.panSpeed = 0.6;
    this.orbit.update();
    this.orbit.addEventListener('start', this.handleOrbitStart);

    // 4. Clean Bright 3-Point Classroom Studio Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0xf0f7ff, 0xcabca8, 0.95);
    hemiLight.position.set(0, 30, 0);
    this.scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff8ed, 1.95);
    keyLight.position.set(7, 13, 8);
    keyLight.castShadow = !this.isSoftwareGl;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 35;
    const d = 8.5;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xdbeafe, 0.85);
    rimLight.position.set(-8, 7, -7);
    this.scene.add(rimLight);

    // 5. Textures, Bright Lab Bench, and 3D Water Sprayer
    this.textures = createSprayerTextures(
      this.renderer.capabilities.getMaxAnisotropy()
    );
    this.labEnv = buildLabEnvironment(this.textures, this.scene);
    this.scene.add(this.labEnv.root);

    this.sprayer = buildSprayer(this.textures, this.isSoftwareGl);
    this.scene.add(this.sprayer.root);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // 6. DOM Pointer & Resize Events
    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
    canvas.addEventListener('webglcontextlost', this.handleContextLost);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.lastTimestamp = performance.now();
    this.tick();
  }

  public updateControls(next: SprayerControls): void {
    const audioChanged = next.audioEnabled !== this.controlsState.audioEnabled;
    this.controlsState = { ...next };
    if (audioChanged) {
      this.audio.setEnabled(next.audioEnabled);
    }
  }

  public pumpOnce(): void {
    triggerSinglePumpStroke(this.physicsState);
  }

  public setValveHeldUI(held: boolean): void {
    this.physicsState.valveHeldUI = held;
  }

  public resetExperiment(): void {
    resetSprayerState(this.physicsState);
  }

  public resetCamera(): void {
    this.cameraResetting = true;
  }

  public highlightPart(partId: SprayerPartId | null): void {
    this.sprayer.highlightPart(partId);
  }

  private handleOrbitStart = (): void => {
    this.cameraResetting = false;
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.callbacks.onContextLost(true);
  };

  private handleContextRestored = (): void => {
    this.callbacks.onContextLost(false);
  };

  private handleResize(): void {
    if (this.disposed) return;
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  private setRayFromClient(clientX: number, clientY: number): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    _rayMouse.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    _rayMouse.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(_rayMouse, this.camera);
  }

  private getVerticalDragWorldY(clientX: number, clientY: number): number | null {
    this.setRayFromClient(clientX, clientY);
    this.camera.getWorldDirection(_camDir);
    _camDir.y = 0;
    if (_camDir.lengthSq() < 0.001) {
      _camDir.set(0, 0, -1);
    } else {
      _camDir.normalize();
    }
    _dragPlane.setFromNormalAndCoplanarPoint(_camDir, new THREE.Vector3(0, 0, 0));
    if (this.raycaster.ray.intersectPlane(_dragPlane, _dragHit)) {
      return _dragHit.y;
    }
    return null;
  }

  private handlePointerDown = (event: PointerEvent): void => {
    this.pointerDownClient.x = event.clientX;
    this.pointerDownClient.y = event.clientY;
    this.setRayFromClient(event.clientX, event.clientY);

    // 1. Check direct Yellow T-Handle vertical drag
    const pumpHits = this.raycaster.intersectObjects(this.sprayer.pumpDragMeshes, false);
    if (pumpHits.length > 0) {
      const hitY = this.getVerticalDragWorldY(event.clientX, event.clientY);
      if (hitY !== null) {
        this.activePointerId = event.pointerId;
        this.physicsState.isDraggingPump = true;
        this.dragStartWorldY = hitY;
        this.dragStartPumpPos = this.physicsState.pumpPosition;
        this.orbit.enabled = false;
        this.renderer.domElement.style.cursor = 'ns-resize';
        return;
      }
    }

    // 2. Check direct Green Trigger Valve press & hold
    const valveHits = this.raycaster.intersectObjects(this.sprayer.valveTriggerMeshes, false);
    if (valveHits.length > 0) {
      this.activePointerId = event.pointerId;
      this.physicsState.valveHeld3D = true;
      this.orbit.enabled = false;
      this.renderer.domElement.style.cursor = 'pointer';
      return;
    }
  };

  private handlePointerMove = (event: PointerEvent): void => {
    // Active pump T-handle vertical drag
    if (this.physicsState.isDraggingPump && event.pointerId === this.activePointerId) {
      const worldY = this.getVerticalDragWorldY(event.clientX, event.clientY);
      if (worldY !== null) {
        const deltaY = worldY - this.dragStartWorldY;
        // 1.76 units = full piston stroke (0..1)
        const nextPos = THREE.MathUtils.clamp(
          this.dragStartPumpPos + deltaY / 1.76,
          0,
          1
        );
        this.physicsState.pumpPosition = nextPos;
      }
      return;
    }

    if (this.physicsState.valveHeld3D) return;

    // Throttled hover cursor feedback over canvas
    if (event.target !== this.renderer.domElement) return;
    const now = performance.now();
    if (now - this.lastHoverRaycast < 65) return;
    this.lastHoverRaycast = now;

    this.setRayFromClient(event.clientX, event.clientY);
    if (this.raycaster.intersectObjects(this.sprayer.pumpDragMeshes, false).length > 0) {
      this.renderer.domElement.style.cursor = 'ns-resize';
    } else if (
      this.raycaster.intersectObjects(this.sprayer.interactiveMeshes, false).length > 0
    ) {
      this.renderer.domElement.style.cursor = 'pointer';
    } else {
      this.renderer.domElement.style.cursor = 'grab';
    }
  };

  private handlePointerUp = (event: PointerEvent): void => {
    const dx = event.clientX - this.pointerDownClient.x;
    const dy = event.clientY - this.pointerDownClient.y;
    const wasTap = dx * dx + dy * dy < 36;

    if (this.physicsState.isDraggingPump && event.pointerId === this.activePointerId) {
      this.physicsState.isDraggingPump = false;
      this.activePointerId = null;
      this.orbit.enabled = true;
      this.renderer.domElement.style.cursor = 'grab';
      if (wasTap) {
        // Quick tap on T-handle also triggers 1 convenient pump stroke!
        triggerSinglePumpStroke(this.physicsState);
        this.callbacks.onPartSelect('pumpHandle');
      }
      return;
    }

    if (this.physicsState.valveHeld3D && event.pointerId === this.activePointerId) {
      this.physicsState.valveHeld3D = false;
      this.activePointerId = null;
      this.orbit.enabled = true;
      this.renderer.domElement.style.cursor = 'grab';
      return;
    }

    // Standard part inspection click on canvas
    if (wasTap && event.target === this.renderer.domElement) {
      this.setRayFromClient(event.clientX, event.clientY);
      const hits = this.raycaster.intersectObjects(this.sprayer.interactiveMeshes, false);
      if (hits.length > 0) {
        const partId = hits[0].object.userData.partId as SprayerPartId | undefined;
        if (partId) {
          this.callbacks.onPartSelect(partId);
          return;
        }
      }
      this.callbacks.onPartSelect(null);
    }
  };

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (gl && typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = window.setTimeout(cb, 80);
    }
  }

  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    const dt = Math.min((now - this.lastTimestamp) / 1000, 0.05);
    this.lastTimestamp = now;
    this.elapsed += dt;

    // 1. Step physics
    const metrics = stepSprayerPhysics(this.physicsState, this.controlsState, dt);
    const deltaPRatio = Math.min(1, metrics.deltaPKpa / (MAX_PRESSURE_KPA - P0_KPA));

    // 2. Smooth camera reset if requested
    if (this.cameraResetting) {
      const lambda = 6.5;
      this.camera.position.x = THREE.MathUtils.damp(
        this.camera.position.x,
        DEFAULT_CAM_POS.x,
        lambda,
        dt
      );
      this.camera.position.y = THREE.MathUtils.damp(
        this.camera.position.y,
        DEFAULT_CAM_POS.y,
        lambda,
        dt
      );
      this.camera.position.z = THREE.MathUtils.damp(
        this.camera.position.z,
        DEFAULT_CAM_POS.z,
        lambda,
        dt
      );
      this.orbit.target.x = THREE.MathUtils.damp(
        this.orbit.target.x,
        DEFAULT_CAM_TARGET.x,
        lambda,
        dt
      );
      this.orbit.target.y = THREE.MathUtils.damp(
        this.orbit.target.y,
        DEFAULT_CAM_TARGET.y,
        lambda,
        dt
      );
      this.orbit.target.z = THREE.MathUtils.damp(
        this.orbit.target.z,
        DEFAULT_CAM_TARGET.z,
        lambda,
        dt
      );
      if (
        this.camera.position.distanceToSquared(DEFAULT_CAM_POS) < 0.001 &&
        this.orbit.target.distanceToSquared(DEFAULT_CAM_TARGET) < 0.001
      ) {
        this.cameraResetting = false;
      }
    }
    this.orbit.update();

    // 3. Update 3D Sprayer, Lab Bench & Procedural Audio
    this.sprayer.update({
      dt,
      elapsed: this.elapsed,
      waterFraction: this.physicsState.waterFraction,
      pumpPosition: this.physicsState.pumpPosition,
      pumpVelocity: this.physicsState.pumpVelocity,
      lastInjectIntensity: this.physicsState.lastInjectIntensity,
      deltaPRatio,
      valveOpen: metrics.valveOpen,
      nozzleState: metrics.nozzleState,
      sprayIntensity: metrics.sprayIntensity,
      waterRippleEnergy: this.physicsState.waterRippleEnergy,
      showArrows: this.controlsState.showLabelsAndArrows,
    });

    this.labEnv.update(
      dt,
      this.elapsed,
      metrics.nozzleState === 'spraying' ? metrics.sprayIntensity : 0
    );

    this.audio.update({
      valveOpen: metrics.valveOpen,
      sprayIntensity: metrics.sprayIntensity,
      pumpVelocity: this.physicsState.pumpVelocity,
      isAirOnly: metrics.nozzleState === 'empty_air',
    });

    // 4. Render frame
    this.renderer.render(this.scene, this.camera);

    // 5. Emit throttled UI metrics & 3D projected labels (~18 Hz)
    if (now - this.lastMetricsEmit >= 55) {
      this.lastMetricsEmit = now;
      this.callbacks.onMetrics(metrics);

      if (this.controlsState.showLabelsAndArrows) {
        const w = this.container.clientWidth;
        const h = this.container.clientHeight;
        for (let i = 0; i < PART_IDS.length; i++) {
          const id = PART_IDS[i];
          const anchor = this.sprayer.labelAnchors[id];
          anchor.getWorldPosition(_projVec);
          _projVec.project(this.camera);
          const inFront = _projVec.z >= -1 && _projVec.z <= 1;
          const sx = (_projVec.x * 0.5 + 0.5) * w;
          const sy = (-_projVec.y * 0.5 + 0.5) * h;
          const inBounds = sx > 20 && sx < w - 20 && sy > 20 && sy < h - 20;
          const item = this.projectedLabels[i];
          item.x = sx;
          item.y = sy;
          item.visible = inFront && inBounds;
        }
        this.callbacks.onLabelsUpdate(this.projectedLabels.map((l) => ({ ...l })));
      }
    }

    // 6. Schedule next frame
    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    this.resizeObserver.disconnect();
    this.orbit.removeEventListener('start', this.handleOrbitStart);
    this.orbit.dispose();

    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);
    canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.sprayer.dispose();
    this.labEnv.dispose();
    this.textures.dispose();
    this.audio.dispose();

    if (this.scene.environment) {
      this.scene.environment.dispose();
    }
    this.renderer.dispose();
    if (canvas.parentElement === this.container) {
      this.container.removeChild(canvas);
    }
  }
}
