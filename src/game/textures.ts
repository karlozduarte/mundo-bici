import * as THREE from 'three';

export interface ProceduralTextureSet {
  asphalt: THREE.CanvasTexture;
  cobblestone: THREE.CanvasTexture;
  sidewalk: THREE.CanvasTexture;
  grass: THREE.CanvasTexture;
  roofTile: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  waterNormalBump: THREE.CanvasTexture;
  plasterBump: THREE.CanvasTexture;
  windowFacadeCache: Map<string, THREE.CanvasTexture>;
  signCache: Map<string, THREE.CanvasTexture>;
  dispose: () => void;
}

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  maxAnisotropy: number,
  isColor: boolean
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAnisotropy;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

function createSeededRandom(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const created: THREE.CanvasTexture[] = [];
  const windowFacadeCache = new Map<string, THREE.CanvasTexture>();
  const signCache = new Map<string, THREE.CanvasTexture>();

  // 1. Asphalt
  const [asphC, asphCtx] = makeCanvas(512, 512);
  const randA = createSeededRandom(101);
  asphCtx.fillStyle = '#3c434a';
  asphCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 12000; i++) {
    const x = randA() * 512;
    const y = randA() * 512;
    const v = 50 + Math.floor(randA() * 34);
    const sz = randA() < 0.8 ? 1.5 : 2.5;
    asphCtx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    asphCtx.fillRect(x, y, sz, sz);
  }
  // subtle aggregate speckles
  for (let i = 0; i < 1800; i++) {
    const x = randA() * 512;
    const y = randA() * 512;
    asphCtx.fillStyle = randA() > 0.5 ? 'rgba(200,208,216,0.08)' : 'rgba(18,22,26,0.14)';
    asphCtx.fillRect(x, y, 2, 2);
  }
  const asphalt = configureTexture(asphC, 24, 24, maxAnisotropy, true);
  created.push(asphalt);

  // 2. Cobblestone plaza
  const [cobC, cobCtx] = makeCanvas(512, 512);
  const randC = createSeededRandom(202);
  cobCtx.fillStyle = '#8b877f';
  cobCtx.fillRect(0, 0, 512, 512);
  const rows = 12;
  const cols = 8;
  const rh = 512 / rows;
  const cw = 512 / cols;
  for (let r = 0; r < rows; r++) {
    const offset = r % 2 === 0 ? 0 : cw * 0.5;
    for (let c = -1; c <= cols; c++) {
      const shade = 165 + Math.floor(randC() * 38);
      const warm = Math.floor(randC() * 14);
      cobCtx.fillStyle = `rgb(${shade + warm},${shade + Math.floor(warm * 0.6)},${shade - 6})`;
      const x = c * cw + offset + 3;
      const y = r * rh + 3;
      cobCtx.beginPath();
      cobCtx.roundRect(x, y, cw - 6, rh - 6, 7);
      cobCtx.fill();
      cobCtx.fillStyle = 'rgba(255,255,255,0.12)';
      cobCtx.fillRect(x + 4, y + 3, cw - 16, 4);
    }
  }
  const cobblestone = configureTexture(cobC, 10, 10, maxAnisotropy, true);
  created.push(cobblestone);

  // 3. Sidewalk concrete pavers
  const [swC, swCtx] = makeCanvas(256, 256);
  const randS = createSeededRandom(303);
  swCtx.fillStyle = '#b4b8b4';
  swCtx.fillRect(0, 0, 256, 256);
  const sStep = 64;
  for (let y = 0; y < 256; y += sStep) {
    for (let x = 0; x < 256; x += sStep) {
      const tone = 198 + Math.floor(randS() * 18);
      swCtx.fillStyle = `rgb(${tone},${tone + 1},${tone - 3})`;
      swCtx.fillRect(x + 2, y + 2, sStep - 4, sStep - 4);
    }
  }
  for (let i = 0; i < 1500; i++) {
    swCtx.fillStyle = randS() > 0.5 ? 'rgba(255,255,255,0.09)' : 'rgba(60,65,60,0.06)';
    swCtx.fillRect(randS() * 256, randS() * 256, 2, 2);
  }
  const sidewalk = configureTexture(swC, 2, 2, maxAnisotropy, true);
  created.push(sidewalk);

  // 4. Grass lawn
  const [grC, grCtx] = makeCanvas(512, 512);
  const randG = createSeededRandom(404);
  grCtx.fillStyle = '#6f9b58';
  grCtx.fillRect(0, 0, 512, 512);
  // gentle mowing bands
  for (let y = 0; y < 512; y += 64) {
    grCtx.fillStyle = (y / 64) % 2 === 0 ? 'rgba(255,255,220,0.04)' : 'rgba(25,55,25,0.05)';
    grCtx.fillRect(0, y, 512, 64);
  }
  for (let i = 0; i < 10000; i++) {
    const x = randG() * 512;
    const y = randG() * 512;
    const g = 135 + Math.floor(randG() * 44);
    const r = Math.floor(g * 0.72 + randG() * 14);
    const b = Math.floor(g * 0.56);
    grCtx.fillStyle = `rgb(${r},${g},${b})`;
    grCtx.fillRect(x, y, 2, 4);
  }
  const grass = configureTexture(grC, 30, 30, maxAnisotropy, true);
  created.push(grass);

  // 5. Roof tile bump/pattern (grayscale multiplied by material color)
  const [rfC, rfCtx] = makeCanvas(256, 256);
  rfCtx.fillStyle = '#cfcfcf';
  rfCtx.fillRect(0, 0, 256, 256);
  const tileW = 32;
  const tileH = 32;
  for (let ry = 0; ry < 256; ry += tileH) {
    const off = (ry / tileH) % 2 === 0 ? 0 : tileW * 0.5;
    for (let rx = -tileW; rx <= 256; rx += tileW) {
      const grad = rfCtx.createLinearGradient(rx + off, ry, rx + off + tileW, ry);
      grad.addColorStop(0, '#a8a8a8');
      grad.addColorStop(0.5, '#f2f2f2');
      grad.addColorStop(1, '#9c9c9c');
      rfCtx.fillStyle = grad;
      rfCtx.fillRect(rx + off + 1, ry + 1, tileW - 2, tileH - 3);
      rfCtx.fillStyle = 'rgba(0,0,0,0.22)';
      rfCtx.fillRect(rx + off, ry + tileH - 3, tileW, 3);
    }
  }
  const roofTile = configureTexture(rfC, 3, 2, maxAnisotropy, true);
  created.push(roofTile);

  // 6. Contact shadow soft radial gradient
  const [shC, shCtx] = makeCanvas(256, 256);
  const sGrad = shCtx.createRadialGradient(128, 128, 18, 128, 128, 122);
  sGrad.addColorStop(0, 'rgba(15, 22, 28, 0.55)');
  sGrad.addColorStop(0.45, 'rgba(15, 22, 28, 0.28)');
  sGrad.addColorStop(0.8, 'rgba(15, 22, 28, 0.08)');
  sGrad.addColorStop(1, 'rgba(15, 22, 28, 0)');
  shCtx.fillStyle = sGrad;
  shCtx.fillRect(0, 0, 256, 256);
  const contactShadow = new THREE.CanvasTexture(shC);
  contactShadow.colorSpace = THREE.SRGBColorSpace;
  contactShadow.needsUpdate = true;
  created.push(contactShadow);

  // 7. Water subtle ripple bump
  const [wtC, wtCtx] = makeCanvas(256, 256);
  const randW = createSeededRandom(505);
  wtCtx.fillStyle = '#808080';
  wtCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 420; i++) {
    const x = randW() * 256;
    const y = randW() * 256;
    const w = 14 + randW() * 32;
    wtCtx.fillStyle = randW() > 0.5 ? 'rgba(220,220,220,0.18)' : 'rgba(50,50,50,0.18)';
    wtCtx.beginPath();
    wtCtx.ellipse(x, y, w, 3 + randW() * 4, 0, 0, Math.PI * 2);
    wtCtx.fill();
  }
  const waterNormalBump = configureTexture(wtC, 4, 4, maxAnisotropy, false);
  created.push(waterNormalBump);

  // 8. Subtle stucco plaster bump
  const [plC, plCtx] = makeCanvas(256, 256);
  const randP = createSeededRandom(606);
  plCtx.fillStyle = '#808080';
  plCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4000; i++) {
    const v = 100 + Math.floor(randP() * 55);
    plCtx.fillStyle = `rgb(${v},${v},${v})`;
    plCtx.fillRect(randP() * 256, randP() * 256, 3, 3);
  }
  const plasterBump = configureTexture(plC, 2, 2, maxAnisotropy, false);
  created.push(plasterBump);

  return {
    asphalt,
    cobblestone,
    sidewalk,
    grass,
    roofTile,
    contactShadow,
    waterNormalBump,
    plasterBump,
    windowFacadeCache,
    signCache,
    dispose: () => {
      created.forEach((t) => t.dispose());
      windowFacadeCache.forEach((t) => t.dispose());
      signCache.forEach((t) => t.dispose());
    },
  };
}

export function getFacadeTexture(
  textures: ProceduralTextureSet,
  baseHex: string,
  trimHex: string,
  shutterHex: string,
  floors: number,
  windowsPerFloor: number,
  hasShopfront: boolean,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const key = `${baseHex}_${trimHex}_${shutterHex}_${floors}_${windowsPerFloor}_${hasShopfront ? 1 : 0}`;
  const cached = textures.windowFacadeCache.get(key);
  if (cached) return cached;

  const [canvas, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle horizontal stone band / base plinth
  ctx.fillStyle = trimHex;
  ctx.fillRect(0, 470, 512, 42);
  ctx.fillStyle = 'rgba(0,0,0,0.06)';
  ctx.fillRect(0, 0, 512, 16);

  // Subtle plaster grain
  const rand = createSeededRandom(key.length * 131 + floors * 17);
  for (let i = 0; i < 1600; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.04)';
    ctx.fillRect(rand() * 512, rand() * 512, 3, 3);
  }

  const floorHeight = 460 / floors;

  for (let f = 0; f < floors; f++) {
    const floorTop = f * floorHeight + 18;
    const isGround = f === floors - 1;

    // Cornice line between floors
    if (f > 0) {
      ctx.fillStyle = trimHex;
      ctx.fillRect(0, floorTop - 16, 512, 8);
      ctx.fillStyle = 'rgba(0,0,0,0.1)';
      ctx.fillRect(0, floorTop - 8, 512, 4);
    }

    if (isGround && hasShopfront) {
      // Cozy shopfront glass + door
      const shopY = floorTop + 14;
      const shopH = floorHeight - 24;
      ctx.fillStyle = trimHex;
      ctx.fillRect(36, shopY - 6, 440, shopH + 10);
      // large display window
      const glassGrad = ctx.createLinearGradient(52, shopY, 320, shopY + shopH);
      glassGrad.addColorStop(0, '#5a788b');
      glassGrad.addColorStop(0.5, '#3b5363');
      glassGrad.addColorStop(1, '#263642');
      ctx.fillStyle = glassGrad;
      ctx.fillRect(52, shopY + 6, 260, shopH - 22);
      // diagonal reflection
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.beginPath();
      ctx.moveTo(85, shopY + 6);
      ctx.lineTo(135, shopY + 6);
      ctx.lineTo(90, shopY + shopH - 16);
      ctx.lineTo(52, shopY + shopH - 16);
      ctx.closePath();
      ctx.fill();
      // wooden door
      ctx.fillStyle = shutterHex;
      ctx.fillRect(344, shopY + 6, 112, shopH - 6);
      ctx.fillStyle = '#5a788b';
      ctx.fillRect(362, shopY + 22, 76, shopH * 0.42);
      ctx.fillStyle = '#d9b562';
      ctx.beginPath();
      ctx.arc(438, shopY + shopH * 0.62, 5, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }

    const colW = 512 / windowsPerFloor;
    for (let c = 0; c < windowsPerFloor; c++) {
      const cx = c * colW + colW * 0.5;
      const winW = Math.min(72, colW * 0.44);
      const winH = Math.min(115, floorHeight * 0.58);
      const wx = cx - winW * 0.5;
      const wy = floorTop + (floorHeight - winH) * 0.42;

      // Shutters
      ctx.fillStyle = shutterHex;
      ctx.fillRect(wx - winW * 0.34, wy, winW * 0.3, winH);
      ctx.fillRect(wx + winW + winW * 0.04, wy, winW * 0.3, winH);
      ctx.fillStyle = 'rgba(0,0,0,0.14)';
      for (let ly = wy + 8; ly < wy + winH - 6; ly += 10) {
        ctx.fillRect(wx - winW * 0.31, ly, winW * 0.24, 2);
        ctx.fillRect(wx + winW + winW * 0.07, ly, winW * 0.24, 2);
      }

      // Window frame
      ctx.fillStyle = trimHex;
      ctx.fillRect(wx - 5, wy - 5, winW + 10, winH + 10);

      // Glass
      const g = ctx.createLinearGradient(wx, wy, wx + winW, wy + winH);
      g.addColorStop(0, '#78a1bd');
      g.addColorStop(0.55, '#466880');
      g.addColorStop(1, '#2b4354');
      ctx.fillStyle = g;
      ctx.fillRect(wx, wy, winW, winH);

      // Highlight
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.beginPath();
      ctx.moveTo(wx + 4, wy);
      ctx.lineTo(wx + 20, wy);
      ctx.lineTo(wx + 4, wy + winH * 0.55);
      ctx.closePath();
      ctx.fill();

      // Mullions
      ctx.fillStyle = trimHex;
      ctx.fillRect(cx - 2, wy, 4, winH);
      ctx.fillRect(wx, wy + winH * 0.45, winW, 4);

      // Sill
      ctx.fillStyle = trimHex;
      ctx.fillRect(wx - 9, wy + winH + 2, winW + 18, 9);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  textures.windowFacadeCache.set(key, tex);
  return tex;
}

export function getSignTexture(
  textures: ProceduralTextureSet,
  label: string,
  bgHex: string,
  textHex: string,
  borderHex: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const key = `${label}_${bgHex}_${textHex}`;
  const cached = textures.signCache.get(key);
  if (cached) return cached;

  const [canvas, ctx] = makeCanvas(512, 160);
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = borderHex;
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 492, 140);

  ctx.fillStyle = textHex;
  ctx.font = '700 54px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 256, 82);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  textures.signCache.set(key, tex);
  return tex;
}
