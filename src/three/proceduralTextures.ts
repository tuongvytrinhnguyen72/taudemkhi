import * as THREE from 'three';

export interface SprayerTextureSet {
  tableTopMap: THREE.CanvasTexture;
  bottleScaleMap: THREE.CanvasTexture;
  capGripBumpMap: THREE.CanvasTexture;
  rulerMatMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  dropletSpriteMap: THREE.CanvasTexture;
  dispose: () => void;
}

export function createSprayerTextures(maxAnisotropy: number): SprayerTextureSet {
  const aniso = Math.min(maxAnisotropy || 4, 8);

  // 1. Clean bright laboratory bench light-oak wood grain tabletop
  const tableCanvas = document.createElement('canvas');
  tableCanvas.width = 512;
  tableCanvas.height = 512;
  const tctx = tableCanvas.getContext('2d')!;
  tctx.fillStyle = '#efe6d8';
  tctx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 3) {
    const wave = Math.sin(y * 0.08) * 6;
    tctx.strokeStyle =
      y % 9 === 0 ? 'rgba(180, 152, 118, 0.22)' : 'rgba(255, 252, 245, 0.26)';
    tctx.lineWidth = 1.6;
    tctx.beginPath();
    tctx.moveTo(0, y);
    tctx.bezierCurveTo(170, y + wave, 340, y - wave, 512, y);
    tctx.stroke();
  }
  // Subtle lab grid seams
  tctx.strokeStyle = 'rgba(148, 130, 108, 0.14)';
  tctx.lineWidth = 1;
  for (let i = 0; i <= 512; i += 128) {
    tctx.beginPath();
    tctx.moveTo(i, 0);
    tctx.lineTo(i, 512);
    tctx.stroke();
  }
  const tableTopMap = new THREE.CanvasTexture(tableCanvas);
  tableTopMap.wrapS = THREE.RepeatWrapping;
  tableTopMap.wrapT = THREE.RepeatWrapping;
  tableTopMap.repeat.set(3, 2);
  tableTopMap.colorSpace = THREE.SRGBColorSpace;
  tableTopMap.anisotropy = aniso;

  // 2. Transparent volume graduation markings printed on sprayer bottle (ml)
  const scaleCanvas = document.createElement('canvas');
  scaleCanvas.width = 512;
  scaleCanvas.height = 512;
  const sctx = scaleCanvas.getContext('2d')!;
  sctx.clearRect(0, 0, 512, 512);
  // Draw crisp graduation lines along front face (u ~ 0.25)
  const gx = 132;
  sctx.strokeStyle = 'rgba(15, 23, 42, 0.65)';
  sctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  sctx.font = '600 18px "JetBrains Mono", monospace';
  sctx.textBaseline = 'middle';

  // Vertical backbone
  sctx.lineWidth = 2;
  sctx.beginPath();
  sctx.moveTo(gx, 95);
  sctx.lineTo(gx, 445);
  sctx.stroke();

  const marks = [
    { label: '1000 ml', y: 100 },
    { label: '800', y: 170 },
    { label: '600', y: 240 },
    { label: '400', y: 310 },
    { label: '200', y: 380 },
  ];
  for (const m of marks) {
    sctx.lineWidth = 2.4;
    sctx.beginPath();
    sctx.moveTo(gx, m.y);
    sctx.lineTo(gx + 22, m.y);
    sctx.stroke();
    sctx.fillText(m.label, gx + 28, m.y);
  }
  // Minor 100 ml ticks
  sctx.lineWidth = 1.5;
  for (let y = 135; y <= 415; y += 70) {
    sctx.beginPath();
    sctx.moveTo(gx, y);
    sctx.lineTo(gx + 13, y);
    sctx.stroke();
  }
  const bottleScaleMap = new THREE.CanvasTexture(scaleCanvas);
  bottleScaleMap.colorSpace = THREE.SRGBColorSpace;
  bottleScaleMap.anisotropy = aniso;

  // 3. Green cap knurled vertical grip bump texture
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 256;
  bumpCanvas.height = 64;
  const bctx = bumpCanvas.getContext('2d')!;
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 256, 64);
  for (let x = 0; x < 256; x += 8) {
    bctx.fillStyle = '#e5e5e5';
    bctx.fillRect(x, 0, 4, 64);
    bctx.fillStyle = '#383838';
    bctx.fillRect(x + 4, 0, 4, 64);
  }
  const capGripBumpMap = new THREE.CanvasTexture(bumpCanvas);
  capGripBumpMap.wrapS = THREE.RepeatWrapping;
  capGripBumpMap.wrapT = THREE.ClampToEdgeWrapping;
  capGripBumpMap.repeat.set(3, 1);
  capGripBumpMap.colorSpace = THREE.NoColorSpace;

  // 4. Lab bench measurement ruler strip (0 cm .. 70 cm) to gauge spray reach
  const rulerCanvas = document.createElement('canvas');
  rulerCanvas.width = 1024;
  rulerCanvas.height = 192;
  const rctx = rulerCanvas.getContext('2d')!;
  rctx.fillStyle = '#f8fafc';
  rctx.fillRect(0, 0, 1024, 192);
  rctx.strokeStyle = '#cbd5e1';
  rctx.lineWidth = 4;
  rctx.strokeRect(4, 4, 1016, 184);

  rctx.fillStyle = '#475569';
  rctx.strokeStyle = '#64748b';
  rctx.font = '600 26px "JetBrains Mono", monospace';
  rctx.textAlign = 'center';

  const cmCount = 70;
  const padX = 48;
  const spanX = 1024 - padX * 2;
  for (let cm = 0; cm <= cmCount; cm += 2) {
    const x = padX + (cm / cmCount) * spanX;
    const isMajor = cm % 10 === 0;
    rctx.lineWidth = isMajor ? 3 : 1.5;
    rctx.beginPath();
    rctx.moveTo(x, 12);
    rctx.lineTo(x, isMajor ? 62 : 38);
    rctx.stroke();

    if (isMajor) {
      rctx.fillText(`${cm} cm`, x, 106);
    }
  }
  rctx.fillStyle = '#64748b';
  rctx.font = '500 22px "Plus Jakarta Sans", sans-serif';
  rctx.textAlign = 'left';
  rctx.fillText('Thước đo tầm xa tia nước', padX, 158);

  const rulerMatMap = new THREE.CanvasTexture(rulerCanvas);
  rulerMatMap.colorSpace = THREE.SRGBColorSpace;
  rulerMatMap.anisotropy = aniso;

  // 5. Soft radial contact shadow
  const shCanvas = document.createElement('canvas');
  shCanvas.width = 256;
  shCanvas.height = 256;
  const shctx = shCanvas.getContext('2d')!;
  const shGrad = shctx.createRadialGradient(128, 128, 24, 128, 128, 124);
  shGrad.addColorStop(0, 'rgba(15, 23, 42, 0.42)');
  shGrad.addColorStop(0.58, 'rgba(15, 23, 42, 0.22)');
  shGrad.addColorStop(1, 'rgba(15, 23, 42, 0)');
  shctx.fillStyle = shGrad;
  shctx.fillRect(0, 0, 256, 256);
  const contactShadowMap = new THREE.CanvasTexture(shCanvas);
  contactShadowMap.colorSpace = THREE.SRGBColorSpace;

  // 6. Soft water droplet / mist sprite
  const dropCanvas = document.createElement('canvas');
  dropCanvas.width = 128;
  dropCanvas.height = 128;
  const dctx = dropCanvas.getContext('2d')!;
  const dGrad = dctx.createRadialGradient(54, 54, 4, 64, 64, 58);
  dGrad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
  dGrad.addColorStop(0.35, 'rgba(186, 230, 253, 0.78)');
  dGrad.addColorStop(0.75, 'rgba(56, 189, 248, 0.35)');
  dGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
  dctx.fillStyle = dGrad;
  dctx.fillRect(0, 0, 128, 128);
  const dropletSpriteMap = new THREE.CanvasTexture(dropCanvas);
  dropletSpriteMap.colorSpace = THREE.SRGBColorSpace;

  return {
    tableTopMap,
    bottleScaleMap,
    capGripBumpMap,
    rulerMatMap,
    contactShadowMap,
    dropletSpriteMap,
    dispose: () => {
      tableTopMap.dispose();
      bottleScaleMap.dispose();
      capGripBumpMap.dispose();
      rulerMatMap.dispose();
      contactShadowMap.dispose();
      dropletSpriteMap.dispose();
    },
  };
}
