(() => {
  "use strict";

  // =========================================================================
  // Configuration & Resolution
  // =========================================================================
  const W = 384;
  const H = 216;
  const TOTAL_PIXELS = W * H;
  const TILE_SIZE = 8;
  const TILES_X = W / TILE_SIZE;
  const TILES_Y = H / TILE_SIZE;
  const TOTAL_TILES = TILES_X * TILES_Y;
  const FOV_Y = (60 * Math.PI) / 180;
  const TAN_HALF_FOV = Math.tan(FOV_Y * 0.5);
  const ASPECT = W / H;
  const INV_FOV_X = 1 / (ASPECT * TAN_HALF_FOV);
  const INV_FOV_Y = 1 / TAN_HALF_FOV;
  const HALF_W = W * 0.5;
  const HALF_H = H * 0.5;
  const INF_DEPTH = 1e5;

  // =========================================================================
  // DOM Elements
  // =========================================================================
  const leftCanvas = document.getElementById("leftCanvas");
  const leftCtx = leftCanvas.getContext("2d", { alpha: false });
  leftCanvas.width = W;
  leftCanvas.height = H;

  const rightCanvas = document.getElementById("rightCanvas");
  const rightCtx = rightCanvas.getContext("2d", { alpha: false });
  rightCanvas.width = W;
  rightCanvas.height = H;

  const depthCanvas = document.getElementById("depthCanvas");
  const depthCtx = depthCanvas.getContext("2d", { alpha: false });
  depthCanvas.width = W;
  depthCanvas.height = H;

  const leftWrapper = document.getElementById("leftWrapper");
  const rightWrapper = document.getElementById("rightWrapper");
  const shutterFlashLeft = document.getElementById("shutterFlashLeft");
  const shutterFlashRight = document.getElementById("shutterFlashRight");

  const shutterBadge = document.getElementById("shutterBadge");
  const spiderBadge = document.getElementById("spiderBadge");
  const ldiBadge = document.getElementById("ldiBadge");
  const spinBadge = document.getElementById("spinBadge");

  const graphCanvas = document.getElementById("graphCanvas");
  const graphCtx = graphCanvas.getContext("2d");
  graphCanvas.width = 560;
  graphCanvas.height = 76;
  const graphAvg = document.getElementById("graphAvg");
  const graphPeak = document.getElementById("graphPeak");

  const leftTitle = document.getElementById("leftTitle");
  const selLeftMode = document.getElementById("selLeftMode");
  const hudLeftMs = document.getElementById("hudLeftMs");
  const hudLeftHoles = document.getElementById("hudLeftHoles");
  const hudSpeedup = document.getElementById("hudSpeedup");

  const hudReused = document.getElementById("hudReused");
  const hudLdi = document.getElementById("hudLdi");
  const hudSupp = document.getElementById("hudSupp");
  const hudMs = document.getElementById("hudMs");
  const snapCountLabel = document.getElementById("snapCountLabel");
  const depthInsetTitle = document.getElementById("depthInsetTitle");

  const metricReused = document.getElementById("metricReused");
  const barReused = document.getElementById("barReused");
  const metricLdi = document.getElementById("metricLdi");
  const barLdi = document.getElementById("barLdi");
  const metricSupp = document.getElementById("metricSupp");
  const barSupp = document.getElementById("barSupp");
  const metricRam = document.getElementById("metricRam");
  const metricRamSub = document.getElementById("metricRamSub");
  const metricTiles = document.getElementById("metricTiles");
  const metricTilesPct = document.getElementById("metricTilesPct");

  const btnSnap = document.getElementById("btnSnap");
  const btnReset = document.getElementById("btnReset");
  const btnPeekDemo = document.getElementById("btnPeekDemo");
  const btnFlickDemo = document.getElementById("btnFlickDemo");

  const chkSpider = document.getElementById("chkSpider");
  const chkLdi = document.getElementById("chkLdi");
  const chkHighlight = document.getElementById("chkHighlight");
  const chkBowstring = document.getElementById("chkBowstring");
  const chkDynamic = document.getElementById("chkDynamic");
  const chkAutoSnap = document.getElementById("chkAutoSnap");
  const selAlgo = document.getElementById("selAlgo");
  const rngSuppRate = document.getElementById("rngSuppRate");
  const valSuppRate = document.getElementById("valSuppRate");
  const rngCacheRate = document.getElementById("rngCacheRate");
  const valCacheRate = document.getElementById("valCacheRate");
  const rngFlashSens = document.getElementById("rngFlashSens");
  const valFlashSens = document.getElementById("valFlashSens");
  const rngThreshold = document.getElementById("rngThreshold");
  const valThreshold = document.getElementById("valThreshold");

  // =========================================================================
  // Framebuffers & World-Anchored 2-Layer Snapshot Storage (Zero Drift!)
  // =========================================================================
  const leftImage = leftCtx.createImageData(W, H);
  const leftData = leftImage.data;

  const rightImage = rightCtx.createImageData(W, H);
  const rightData = rightImage.data;

  const depthImage = depthCtx.createImageData(W, H);
  const depthData = depthImage.data;

  // Layer 1 (Front Surface Snapshot — stores exact 3D world pos / sky dir so warping NEVER drifts!)
  const snap1Color = new Uint8ClampedArray(TOTAL_PIXELS * 4);
  const snap1Depth = new Float32Array(TOTAL_PIXELS);
  const snap1WX = new Float32Array(TOTAL_PIXELS); // world X (or sky dir X if depth >= INF_DEPTH)
  const snap1WY = new Float32Array(TOTAL_PIXELS); // world Y (or sky dir Y)
  const snap1WZ = new Float32Array(TOTAL_PIXELS); // world Z (or sky dir Z)

  // Layer 2 (Hidden Ready-State Back Layer — also world-anchored, completely independent of snap1!)
  const snap2Color = new Uint8ClampedArray(TOTAL_PIXELS * 4);
  const snap2Depth = new Float32Array(TOTAL_PIXELS);
  const snap2WX = new Float32Array(TOTAL_PIXELS);
  const snap2WY = new Float32Array(TOTAL_PIXELS);
  const snap2WZ = new Float32Array(TOTAL_PIXELS);
  const snap2Valid = new Uint8Array(TOTAL_PIXELS);

  let hasSnapshot = false;
  let snapCount = 0;

  // Working buffers for Layer 1 warp
  const l1Color = new Uint8ClampedArray(TOTAL_PIXELS * 4);
  const l1Depth = new Float32Array(TOTAL_PIXELS);
  const l1Valid = new Uint8Array(TOTAL_PIXELS);
  const l1WX = new Float32Array(TOTAL_PIXELS);
  const l1WY = new Float32Array(TOTAL_PIXELS);
  const l1WZ = new Float32Array(TOTAL_PIXELS);

  // Working buffers for Right screen
  const rColor = new Uint8ClampedArray(TOTAL_PIXELS * 4);
  const rDepth = new Float32Array(TOTAL_PIXELS);
  const rValid = new Uint8Array(TOTAL_PIXELS); // 0 = hole, 1 = L1 reused, 2 = L2 ready-state
  const rWX = new Float32Array(TOTAL_PIXELS);
  const rWY = new Float32Array(TOTAL_PIXELS);
  const rWZ = new Float32Array(TOTAL_PIXELS);

  const cleanStaticColor = new Uint8ClampedArray(TOTAL_PIXELS * 4);
  const leftDepthBuf = new Float32Array(TOTAL_PIXELS);
  const dirtyTiles = new Uint8Array(TOTAL_TILES);
  const blurTemp = new Uint8ClampedArray(TOTAL_PIXELS * 4);

  // Pre-allocated dirty tile index list (zero per-frame allocations)
  const dirtyTileIdxList = new Int32Array(TOTAL_TILES);
  const dirtyTileDistList = new Float32Array(TOTAL_TILES);

  // Frame-time history for the live Stutter Monitor graph
  const GRAPH_LEN = 140;
  const frameHistory = new Float32Array(GRAPH_LEN);
  let graphHead = 0;
  let graphCount = 0;

  // Precomputed screen-space ray coordinates
  const ndcXTable = new Float32Array(W);
  const ndcYTable = new Float32Array(H);
  for (let x = 0; x < W; x++) ndcXTable[x] = (((x + 0.5) / W) * 2 - 1) * ASPECT * TAN_HALF_FOV;
  for (let y = 0; y < H; y++) ndcYTable[y] = (1 - ((y + 0.5) / H) * 2) * TAN_HALF_FOV;

  // =========================================================================
  // State & Controls
  // =========================================================================
  const state = {
    leftMode: "warp-only", // "warp-only" | "full"
    algo: "tiled",         // "tiled" | "foveated" | "checkerboard" | "exact"
    spiderMode: false,
    spiderCursor: 0,
    ldiEnabled: true,
    highlightSupp: true,
    bowstring: true,
    dynamicObj: true,
    autoSnap: true,
    snapThreshold: 0.22,
    suppRate: 1.0,
    cacheMaxFrames: 120,
    flashSensitivity: 0.06,
    framesSinceSnap: 0,
    frameParity: 0,
    peekDemo: false,
    flickDemo: false,
    flickTimer: 0,
    lastFullMs: 6.0,
    smoothedLeftMs: 0,
    smoothedRightMs: 0,
    bowstringTense: false,
    shutterFlashTimer: 0,
  };

  const DEFAULT_CAM = { x: 0, y: 1.52, z: 4.5, yaw: 0, pitch: -0.04 };
  const cam = { ...DEFAULT_CAM };
  let prevYaw = cam.yaw;
  let angularSpeed = 0;

  const keys = Object.create(null);
  let isDragging = false;
  let lastMouseX = 0;
  let lastMouseY = 0;

  // =========================================================================
  // 3D Scene Definition (Flat typed-friendly structs)
  // =========================================================================
  const sunLen = Math.hypot(0.55, 0.78, 0.35);
  const SUN_X = 0.55 / sunLen;
  const SUN_Y = 0.78 / sunLen;
  const SUN_Z = 0.35 / sunLen;

  // Material IDs: 0=ground, 1=wall, 2=cap, 3=trunk, 4=leaf1, 5=leaf2, 6=leaf3, 7=crate, 8=pillar
  const boxes = [
    { minX: -1.65, maxX: 1.65, minY: 0.0,  maxY: 1.32, minZ: 0.85,  maxZ: 1.35, mat: 1 },
    { minX: -1.72, maxX: 1.72, minY: 1.32, maxY: 1.44, minZ: 0.78,  maxZ: 1.42, mat: 2 },
    { minX: -0.26, maxX: 0.26, minY: 0.0,  maxY: 2.35, minZ: -1.65, maxZ: -1.13, mat: 3 },
    { minX: -3.2,  maxX: -2.2, minY: 0.0,  maxY: 1.0,  minZ: -0.8,  maxZ: 0.2,  mat: 7 },
    { minX: 2.4,   maxX: 3.1,  minY: 0.0,  maxY: 3.2,  minZ: -1.9,  maxZ: -1.2, mat: 8 },
    { minX: -4.1,  maxX: -3.7, minY: 0.0,  maxY: 2.2,  minZ: -5.8,  maxZ: -5.4, mat: 3 },
  ];

  const spheres = [
    { x: 0.0,   y: 2.75, z: -1.39, r: 1.08, r2: 1.08 * 1.08, invR: 1 / 1.08, mat: 4 },
    { x: -0.78, y: 2.35, z: -1.25, r: 0.78, r2: 0.78 * 0.78, invR: 1 / 0.78, mat: 5 },
    { x: 0.82,  y: 2.42, z: -1.48, r: 0.82, r2: 0.82 * 0.82, invR: 1 / 0.82, mat: 5 },
    { x: 0.08,  y: 3.45, z: -1.35, r: 0.72, r2: 0.72 * 0.72, invR: 1 / 0.72, mat: 6 },
    { x: -3.9,  y: 2.8,  z: -5.6,  r: 1.15, r2: 1.15 * 1.15, invR: 1 / 1.15, mat: 5 },
  ];

  const drone = { x: 0, y: 2.1, z: -0.2, r: 0.24, r2: 0.24 * 0.24, invR: 1 / 0.24 };

  // Single reused hit struct (ZERO heap allocations inside raycast loops!)
  const hitRes = { hit: false, t: 0, nx: 0, ny: 0, nz: 0, mat: 0, kind: 0, idx: -1 };
  const camBasis = { x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: -1, rx: 1, ry: 0, rz: 0, ux: 0, uy: 1, uz: 0 };

  function updateCameraBasis(c, out) {
    const cy = Math.cos(c.yaw);
    const sy = Math.sin(c.yaw);
    const cp = Math.cos(c.pitch);
    const sp = Math.sin(c.pitch);

    const fx = sy * cp;
    const fy = sp;
    const fz = -cy * cp;

    out.x = c.x; out.y = c.y; out.z = c.z;
    out.fx = fx; out.fy = fy; out.fz = fz;
    out.rx = cy; out.ry = 0;  out.rz = sy;
    out.ux = -sy * fy;
    out.uy = sy * fx - cy * fz;
    out.uz = cy * fy;
  }

  // =========================================================================
  // Zero-Allocation Analytic Raytracer
  // =========================================================================
  function isInShadow(px, py, pz) {
    const ox = px + SUN_X * 0.02;
    const oy = py + SUN_Y * 0.02;
    const oz = pz + SUN_Z * 0.02;
    const invDX = 1 / SUN_X;
    const invDY = 1 / SUN_Y;
    const invDZ = 1 / SUN_Z;

    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      let t1 = (b.minX - ox) * invDX;
      let t2 = (b.maxX - ox) * invDX;
      let tmin = t1 < t2 ? t1 : t2;
      let tmax = t1 > t2 ? t1 : t2;

      t1 = (b.minY - oy) * invDY;
      t2 = (b.maxY - oy) * invDY;
      const tymin = t1 < t2 ? t1 : t2;
      const tymax = t1 > t2 ? t1 : t2;
      if (tymin > tmin) tmin = tymin;
      if (tymax < tmax) tmax = tymax;
      if (tmin > tmax) continue;

      t1 = (b.minZ - oz) * invDZ;
      t2 = (b.maxZ - oz) * invDZ;
      const tzmin = t1 < t2 ? t1 : t2;
      const tzmax = t1 > t2 ? t1 : t2;
      if (tzmin > tmin) tmin = tzmin;
      if (tzmax < tmax) tmax = tzmax;
      if (tmin <= tmax && tmin > 0.001 && tmin < 20) return true;
    }

    for (let i = 0; i < spheres.length; i++) {
      const s = spheres[i];
      const lx = ox - s.x, ly = oy - s.y, lz = oz - s.z;
      const b = lx * SUN_X + ly * SUN_Y + lz * SUN_Z;
      const c = lx * lx + ly * ly + lz * lz - s.r2;
      const disc = b * b - c;
      if (disc >= 0) {
        const t = -b - Math.sqrt(disc);
        if (t > 0.001 && t < 20) return true;
      }
    }
    return false;
  }

  // Populates global `hitRes` in place (zero allocations)
  function findClosestHit(ox, oy, oz, dx, dy, dz, minT, skipBoxIdx, skipSphereIdx) {
    let bestT = 65.0;
    hitRes.hit = false;

    if (dy < -1e-5) {
      const tg = -oy / dy;
      if (tg > minT && tg < bestT) {
        bestT = tg;
        hitRes.hit = true;
        hitRes.t = tg;
        hitRes.nx = 0; hitRes.ny = 1; hitRes.nz = 0;
        hitRes.mat = 0; hitRes.kind = 0; hitRes.idx = -1;
      }
    }

    const invDX = Math.abs(dx) < 1e-8 ? 1e12 : 1 / dx;
    const invDY = Math.abs(dy) < 1e-8 ? 1e12 : 1 / dy;
    const invDZ = Math.abs(dz) < 1e-8 ? 1e12 : 1 / dz;

    for (let i = 0; i < boxes.length; i++) {
      if (i === skipBoxIdx || (skipBoxIdx === 0 && i === 1) || (skipBoxIdx === 1 && i === 0)) continue;
      const b = boxes[i];

      let tmin = minT;
      let tmax = bestT;
      let nx = 0, ny = 0, nz = 0;

      let t1 = (b.minX - ox) * invDX;
      let t2 = (b.maxX - ox) * invDX;
      let sgn = -1;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; sgn = 1; }
      if (t1 > tmin) { tmin = t1; nx = sgn; ny = 0; nz = 0; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) continue;

      t1 = (b.minY - oy) * invDY;
      t2 = (b.maxY - oy) * invDY;
      sgn = -1;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; sgn = 1; }
      if (t1 > tmin) { tmin = t1; nx = 0; ny = sgn; nz = 0; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) continue;

      t1 = (b.minZ - oz) * invDZ;
      t2 = (b.maxZ - oz) * invDZ;
      sgn = -1;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; sgn = 1; }
      if (t1 > tmin) { tmin = t1; nx = 0; ny = 0; nz = sgn; }
      if (t2 < tmax) tmax = t2;
      if (tmin <= tmax && tmin > minT) {
        bestT = tmin;
        hitRes.hit = true;
        hitRes.t = tmin;
        hitRes.nx = nx; hitRes.ny = ny; hitRes.nz = nz;
        hitRes.mat = b.mat; hitRes.kind = 1; hitRes.idx = i;
      }
    }

    for (let i = 0; i < spheres.length; i++) {
      if (i === skipSphereIdx) continue;
      const s = spheres[i];
      const lx = ox - s.x, ly = oy - s.y, lz = oz - s.z;
      const b = lx * dx + ly * dy + lz * dz;
      const c = lx * lx + ly * ly + lz * lz - s.r2;
      const disc = b * b - c;
      if (disc < 0) continue;
      const t = -b - Math.sqrt(disc);
      if (t > minT && t < bestT) {
        bestT = t;
        hitRes.hit = true;
        hitRes.t = t;
        hitRes.nx = (ox + dx * t - s.x) * s.invR;
        hitRes.ny = (oy + dy * t - s.y) * s.invR;
        hitRes.nz = (oz + dz * t - s.z) * s.invR;
        hitRes.mat = s.mat; hitRes.kind = 2; hitRes.idx = i;
      }
    }
  }

  function shadeCurrentHit(ox, oy, oz, dx, dy, dz, dstColor, idx4) {
    if (!hitRes.hit) {
      let tSky = dy * 1.4 + 0.15;
      if (tSky < 0) tSky = 0; else if (tSky > 1) tSky = 1;
      let r = 135 * (1 - tSky) + 26 * tSky;
      let g = 178 * (1 - tSky) + 64 * tSky;
      let b = 225 * (1 - tSky) + 128 * tSky;
      const sunDot = dx * SUN_X + dy * SUN_Y + dz * SUN_Z;
      if (sunDot > 0.96) {
        const g1 = (sunDot - 0.96) * 25;
        const glow = g1 * g1;
        r += glow * 160; g += glow * 145; b += glow * 100;
      }
      dstColor[idx4] = r > 255 ? 255 : r;
      dstColor[idx4 + 1] = g > 255 ? 255 : g;
      dstColor[idx4 + 2] = b > 255 ? 255 : b;
      dstColor[idx4 + 3] = 255;
      return;
    }

    const t = hitRes.t;
    const hx = ox + dx * t;
    const hy = oy + dy * t;
    const hz = oz + dz * t;
    const mat = hitRes.mat;

    let ar = 180, ag = 180, ab = 180;
    if (mat === 0) {
      const checker = (Math.floor(hx * 1.2) + Math.floor(hz * 1.2)) & 1;
      ar = checker ? 62 : 52; ag = checker ? 94 : 80; ab = checker ? 64 : 55;
    } else if (mat === 1) {
      const hy5 = hy * 5.0;
      const row = Math.floor(hy5);
      const u = (hx + hz) * 2.5 + (row & 1) * 0.5;
      const col = Math.floor(u);
      if ((hy5 - row) < 0.1 || (u - col) < 0.08) {
        ar = 105; ag = 108; ab = 115;
      } else {
        const shade = ((row * 17 + col * 31) & 3) * 7;
        ar = 148 + shade; ag = 132 + shade; ab = 122 + shade;
      }
    } else if (mat === 2) {
      ar = 175; ag = 178; ab = 185;
    } else if (mat === 3) {
      const bark = Math.sin((hx + hz) * 28) * 10;
      ar = 106 + bark; ag = 72 + bark * 0.6; ab = 48 + bark * 0.4;
    } else if (mat === 4) {
      ar = 44; ag = 136; ab = 68;
    } else if (mat === 5) {
      ar = 56; ag = 156; ab = 78;
    } else if (mat === 6) {
      ar = 78; ag = 176; ab = 88;
    } else if (mat === 7) {
      ar = 184; ag = 122; ab = 70;
    } else if (mat === 8) {
      ar = 122; ag = 134; ab = 152;
    }

    let ndl = hitRes.nx * SUN_X + hitRes.ny * SUN_Y + hitRes.nz * SUN_Z;
    if (ndl < 0) ndl = 0;
    const shadow = ndl > 0.01 && isInShadow(hx, hy, hz) ? 0.35 : 1.0;
    const light = 0.34 + ndl * 0.78 * shadow;
    let fog = (t * t) / 1400;
    if (fog > 0.65) fog = 0.65;
    const invFog = 1 - fog;

    const r = ar * light * invFog + 120 * fog;
    const g = ag * light * invFog + 158 * fog;
    const b = ab * light * invFog + 205 * fog;
    dstColor[idx4] = r > 255 ? 255 : r;
    dstColor[idx4 + 1] = g > 255 ? 255 : g;
    dstColor[idx4 + 2] = b > 255 ? 255 : b;
    dstColor[idx4 + 3] = 255;
  }

  // Traces a single pixel, writes RGBA + exact world anchor (WX/WY/WZ) + returns view-Z depth
  function traceAnchoredPixel(basis, px, py, dstColor, dstWX, dstWY, dstWZ, idx) {
    const sx = ndcXTable[px];
    const sy = ndcYTable[py];
    const rdx = basis.fx + basis.rx * sx + basis.ux * sy;
    const rdy = basis.fy + basis.ry * sx + basis.uy * sy;
    const rdz = basis.fz + basis.rz * sx + basis.uz * sy;
    const invLen = 1 / Math.hypot(rdx, rdy, rdz);
    const dx = rdx * invLen, dy = rdy * invLen, dz = rdz * invLen;

    findClosestHit(basis.x, basis.y, basis.z, dx, dy, dz, 0.001, -1, -1);
    shadeCurrentHit(basis.x, basis.y, basis.z, dx, dy, dz, dstColor, idx * 4);

    if (hitRes.hit) {
      const t = hitRes.t;
      if (dstWX) {
        dstWX[idx] = basis.x + dx * t;
        dstWY[idx] = basis.y + dy * t;
        dstWZ[idx] = basis.z + dz * t;
      }
      return t * invLen;
    } else {
      if (dstWX) {
        dstWX[idx] = dx;
        dstWY[idx] = dy;
        dstWZ[idx] = dz;
      }
      return INF_DEPTH;
    }
  }

  // =========================================================================
  // Take a Full Snapshot (World-Anchored 1-Layer or 2-Layer Ready-State LDI)
  // =========================================================================
  function takeSnapshot(basis) {
    const t0 = performance.now();
    snap2Valid.fill(0);

    for (let y = 0; y < H; y++) {
      const sy = ndcYTable[y];
      const row = y * W;
      for (let x = 0; x < W; x++) {
        const idx = row + x;
        const i4 = idx * 4;
        const sx = ndcXTable[x];

        const rdx = basis.fx + basis.rx * sx + basis.ux * sy;
        const rdy = basis.fy + basis.ry * sx + basis.uy * sy;
        const rdz = basis.fz + basis.rz * sx + basis.uz * sy;
        const invLen = 1 / Math.hypot(rdx, rdy, rdz);
        const dx = rdx * invLen, dy = rdy * invLen, dz = rdz * invLen;

        // Layer 1 (Front)
        findClosestHit(basis.x, basis.y, basis.z, dx, dy, dz, 0.001, -1, -1);
        shadeCurrentHit(basis.x, basis.y, basis.z, dx, dy, dz, snap1Color, i4);

        let z1 = INF_DEPTH;
        const hit1Hit = hitRes.hit;
        const hit1T = hitRes.t;
        const hit1Kind = hitRes.kind;
        const hit1Idx = hitRes.idx;

        if (hit1Hit) {
          z1 = hit1T * invLen;
          snap1WX[idx] = basis.x + dx * hit1T;
          snap1WY[idx] = basis.y + dy * hit1T;
          snap1WZ[idx] = basis.z + dz * hit1T;
        } else {
          snap1WX[idx] = dx;
          snap1WY[idx] = dy;
          snap1WZ[idx] = dz;
        }
        snap1Depth[idx] = z1;

        // Layer 2 (Hidden Ready-State Back Layer behind foreground objects)
        if (state.ldiEnabled && hit1Hit && (hit1Kind === 1 || hit1Kind === 2)) {
          const skipB = hit1Kind === 1 ? hit1Idx : -1;
          const skipS = hit1Kind === 2 ? hit1Idx : -1;
          findClosestHit(basis.x, basis.y, basis.z, dx, dy, dz, hit1T + 0.02, skipB, skipS);
          shadeCurrentHit(basis.x, basis.y, basis.z, dx, dy, dz, snap2Color, i4);
          if (hitRes.hit) {
            snap2Depth[idx] = hitRes.t * invLen;
            snap2WX[idx] = basis.x + dx * hitRes.t;
            snap2WY[idx] = basis.y + dy * hitRes.t;
            snap2WZ[idx] = basis.z + dz * hitRes.t;
          } else {
            snap2Depth[idx] = INF_DEPTH;
            snap2WX[idx] = dx;
            snap2WY[idx] = dy;
            snap2WZ[idx] = dz;
          }
          snap2Valid[idx] = 1;
        }

        // Mini depth inset
        const dVis = z1 >= INF_DEPTH ? 12 : Math.max(20, Math.min(255, (255 * (1.2 / (z1 + 0.5))) | 0));
        depthData[i4] = dVis;
        depthData[i4 + 1] = dVis + 12 > 255 ? 255 : dVis + 12;
        depthData[i4 + 2] = dVis + 24 > 255 ? 255 : dVis + 24;
        depthData[i4 + 3] = 255;
      }
    }

    state.lastFullMs = performance.now() - t0;
    hasSnapshot = true;
    snapCount++;
    state.framesSinceSnap = 0;
    snapCountLabel.textContent = `Snap #${snapCount}`;
    depthInsetTitle.textContent = state.ldiEnabled ? "DEPTH L1+L2" : "DEPTH L1";
    depthCtx.putImageData(depthImage, 0, 0);

    shutterFlashLeft.classList.add("flash");
    shutterFlashRight.classList.add("flash");
    state.shutterFlashTimer = 0.22;
    shutterBadge.textContent = `SHUTTER: SNAP #${snapCount}`;
    shutterBadge.className = "pill pill-active-cyan";
    requestAnimationFrame(() => {
      shutterFlashLeft.classList.remove("flash");
      shutterFlashRight.classList.remove("flash");
    });
  }

  // =========================================================================
  // World-Anchored Depth Reprojection (Zero Drift & Independent L1/L2!)
  // =========================================================================
  function splatAnchoredLayer(
    curBasis, srcColor, srcDepth, srcWX, srcWY, srcWZ, srcMask,
    dstColor, dstDepth, dstValid, dstWX, dstWY, dstWZ, validTag
  ) {
    const bx = curBasis.x, by = curBasis.y, bz = curBasis.z;
    const fx = curBasis.fx, fy = curBasis.fy, fz = curBasis.fz;
    const rvx = curBasis.rx, rvy = curBasis.ry, rvz = curBasis.rz;
    const uvx = curBasis.ux, uvy = curBasis.uy, uvz = curBasis.uz;
    const sens = state.flashSensitivity;

    for (let py = 0; py < H; py++) {
      const rowOff = py * W;
      for (let px = 0; px < W; px++) {
        const idx = rowOff + px;
        if (srcMask && srcMask[idx] === 0) continue;

        const z = srcDepth[idx];
        const isSky = z >= INF_DEPTH;
        const wx = srcWX[idx];
        const wy = srcWY[idx];
        const wz = srcWZ[idx];

        const rx = isSky ? wx : wx - bx;
        const ry = isSky ? wy : wy - by;
        const rz = isSky ? wz : wz - bz;

        const cz = rx * fx + ry * fy + rz * fz;
        if (cz <= 0.08) continue;

        const invCZ = 1 / cz;
        const cx = (rx * rvx + ry * rvy + rz * rvz) * invCZ;
        const cy = (rx * uvx + ry * uvy + rz * uvz) * invCZ;

        const nxF = (cx * INV_FOV_X + 1) * HALF_W - 0.5;
        const nyF = (1 - cy * INV_FOV_Y) * HALF_H - 0.5;
        const nx = (nxF + 0.5) | 0;
        const ny = (nyF + 0.5) | 0;
        if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;

        const outZ = isSky ? INF_DEPTH : cz;
        const src4 = idx * 4;
        const sr = srcColor[src4];
        const sg = srcColor[src4 + 1];
        const sb = srcColor[src4 + 2];

        let continuous = isSky;
        if (!isSky && px + 1 < W && py + 1 < H) {
          const thr = z * sens;
          const zr = srcDepth[idx + 1];
          const zb = srcDepth[idx + W];
          if ((!srcMask || (srcMask[idx + 1] && srcMask[idx + W])) && Math.abs(zr - z) < thr && Math.abs(zb - z) < thr) {
            continuous = true;
          }
        }

        const dstIdx = ny * W + nx;
        if (outZ < dstDepth[dstIdx]) {
          dstDepth[dstIdx] = outZ;
          dstValid[dstIdx] = validTag;
          dstWX[dstIdx] = wx; dstWY[dstIdx] = wy; dstWZ[dstIdx] = wz;
          const d4 = dstIdx * 4;
          dstColor[d4] = sr; dstColor[d4 + 1] = sg; dstColor[d4 + 2] = sb; dstColor[d4 + 3] = 255;
        }

        if (continuous) {
          const sx2 = nxF > nx ? nx + 1 : nx - 1;
          const sy2 = nyF > ny ? ny + 1 : ny - 1;
          if (sx2 >= 0 && sx2 < W) {
            const i2 = ny * W + sx2;
            if (outZ < dstDepth[i2]) {
              dstDepth[i2] = outZ;
              dstValid[i2] = validTag;
              dstWX[i2] = wx; dstWY[i2] = wy; dstWZ[i2] = wz;
              const d4 = i2 * 4;
              dstColor[d4] = sr; dstColor[d4 + 1] = sg; dstColor[d4 + 2] = sb; dstColor[d4 + 3] = 255;
            }
          }
          if (sy2 >= 0 && sy2 < H) {
            const i3 = sy2 * W + nx;
            if (outZ < dstDepth[i3]) {
              dstDepth[i3] = outZ;
              dstValid[i3] = validTag;
              dstWX[i3] = wx; dstWY[i3] = wy; dstWZ[i3] = wz;
              const d4 = i3 * 4;
              dstColor[d4] = sr; dstColor[d4 + 1] = sg; dstColor[d4 + 2] = sb; dstColor[d4 + 3] = 255;
            }
          }
        }
      }
    }
  }

  // =========================================================================
  // Live Dynamic Layer (Hovering Drone)
  // =========================================================================
  function renderDynamicDrone(basis, timeSec, dstData, depthBuf) {
    drone.x = Math.sin(timeSec * 1.15) * 1.55;
    drone.y = 1.95 + Math.sin(timeSec * 2.4) * 0.35;
    drone.z = -0.15 + Math.cos(timeSec * 1.15) * 1.1;

    const rx = drone.x - basis.x;
    const ry = drone.y - basis.y;
    const rz = drone.z - basis.z;
    const cz = rx * basis.fx + ry * basis.fy + rz * basis.fz;
    if (cz <= 0.35) return;

    const cx = (rx * basis.rx + ry * basis.ry + rz * basis.rz) / cz;
    const cy = (rx * basis.ux + ry * basis.uy + rz * basis.uz) / cz;
    const centerX = (cx * INV_FOV_X + 1) * HALF_W;
    const centerY = (1 - cy * INV_FOV_Y) * HALF_H;
    const radiusPx = Math.ceil((drone.r / cz) * INV_FOV_Y * HALF_H) + 3;

    const x0 = Math.max(0, Math.floor(centerX - radiusPx));
    const x1 = Math.min(W - 1, Math.ceil(centerX + radiusPx));
    const y0 = Math.max(0, Math.floor(centerY - radiusPx));
    const y1 = Math.min(H - 1, Math.ceil(centerY + radiusPx));

    for (let y = y0; y <= y1; y++) {
      const sy = ndcYTable[y];
      for (let x = x0; x <= x1; x++) {
        const sx = ndcXTable[x];
        const rdx = basis.fx + basis.rx * sx + basis.ux * sy;
        const rdy = basis.fy + basis.ry * sx + basis.uy * sy;
        const rdz = basis.fz + basis.rz * sx + basis.uz * sy;
        const invLen = 1 / Math.hypot(rdx, rdy, rdz);
        const dx = rdx * invLen, dy = rdy * invLen, dz = rdz * invLen;

        const lx = basis.x - drone.x, ly = basis.y - drone.y, lz = basis.z - drone.z;
        const b = lx * dx + ly * dy + lz * dz;
        const c = lx * lx + ly * ly + lz * lz - drone.r2;
        const disc = b * b - c;
        if (disc < 0) continue;
        const t = -b - Math.sqrt(disc);
        if (t <= 0.001) continue;
        const z = t * invLen;
        const idx = y * W + x;
        if (z < depthBuf[idx]) {
          depthBuf[idx] = z;
          const nx = (basis.x + dx * t - drone.x) * drone.invR;
          const ny = (basis.y + dy * t - drone.y) * drone.invR;
          const nz = (basis.z + dz * t - drone.z) * drone.invR;
          let ndl = nx * SUN_X + ny * SUN_Y + nz * SUN_Z;
          if (ndl < 0.25) ndl = 0.25;
          const d4 = idx * 4;
          dstData[d4] = Math.min(255, 255 * ndl + 30);
          dstData[d4 + 1] = Math.min(255, 190 * ndl + 20);
          dstData[d4 + 2] = Math.min(255, 45 * ndl);
          dstData[d4 + 3] = 255;
        }
      }
    }
  }

  function applySpinBlur(src, dst, radius) {
    const r = Math.min(9, Math.max(2, radius | 0));
    const inv = 1 / (r * 2 + 1);
    for (let y = 0; y < H; y++) {
      const row = y * W;
      for (let x = 0; x < W; x++) {
        let sr = 0, sg = 0, sb = 0;
        for (let k = -r; k <= r; k++) {
          let sx = x + k;
          if (sx < 0) sx = 0; else if (sx >= W) sx = W - 1;
          const i4 = (row + sx) * 4;
          sr += src[i4]; sg += src[i4 + 1]; sb += src[i4 + 2];
        }
        const o4 = (row + x) * 4;
        dst[o4] = sr * inv; dst[o4 + 1] = sg * inv; dst[o4 + 2] = sb * inv; dst[o4 + 3] = 255;
      }
    }
  }

  // =========================================================================
  // Main Dual-Screen Render Loop
  // =========================================================================
  let lastTime = performance.now();

  function frame(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    const timeSec = now * 0.001;

    updateCamera(dt, timeSec);
    updateCameraBasis(cam, camBasis);

    let dYaw = cam.yaw - prevYaw;
    while (dYaw > Math.PI) dYaw -= Math.PI * 2;
    while (dYaw < -Math.PI) dYaw += Math.PI * 2;
    prevYaw = cam.yaw;
    angularSpeed = angularSpeed * 0.65 + (Math.abs(dYaw) / Math.max(0.008, dt)) * 0.35;

    const isFastSpin = state.bowstring && angularSpeed > 2.2;

    if (!hasSnapshot) {
      takeSnapshot(camBasis);
    }

    // --- 1. Warp Layer 1 (World-Anchored — Zero Drift!) ---
    const tWarpStart = performance.now();
    l1Depth.fill(INF_DEPTH + 1);
    l1Valid.fill(0);
    splatAnchoredLayer(
      camBasis, snap1Color, snap1Depth, snap1WX, snap1WY, snap1WZ, null,
      l1Color, l1Depth, l1Valid, l1WX, l1WY, l1WZ, 1
    );
    const warpL1Ms = performance.now() - tWarpStart;

    // --- 2. Render LEFT Screen (Reference: Warp-Only OR Full Live Render) ---
    const tLeftStart = performance.now();
    let leftHolePixels = 0;
    if (state.leftMode === "full") {
      for (let y = 0; y < H; y++) {
        const row = y * W;
        for (let x = 0; x < W; x++) {
          const idx = row + x;
          leftDepthBuf[idx] = traceAnchoredPixel(camBasis, x, y, leftData, null, null, null, idx);
        }
      }
      leftHolePixels = 0;
    } else {
      leftDepthBuf.set(l1Depth);
      for (let i = 0; i < TOTAL_PIXELS; i++) {
        const i4 = i * 4;
        if (l1Valid[i] === 0) {
          leftData[i4] = 244; leftData[i4 + 1] = 63; leftData[i4 + 2] = 142; leftData[i4 + 3] = 255;
          leftHolePixels++;
        } else {
          leftData[i4] = l1Color[i4]; leftData[i4 + 1] = l1Color[i4 + 1]; leftData[i4 + 2] = l1Color[i4 + 2]; leftData[i4 + 3] = 255;
        }
      }
    }
    if (state.dynamicObj) {
      renderDynamicDrone(camBasis, timeSec, leftData, leftDepthBuf);
    }
    const leftMs = (state.leftMode === "warp-only" ? warpL1Ms : 0) + (performance.now() - tLeftStart);

    // --- 3. Render RIGHT Screen (Active Model) ---
    const tRightStart = performance.now();
    let l1Reused = 0;
    let l2Surfaced = 0;
    let suppPixels = 0;
    let dirtyTileCount = 0;

    if (isFastSpin) {
      state.bowstringTense = true;
      for (let i = 0; i < TOTAL_PIXELS; i++) {
        const i4 = i * 4;
        if (l1Valid[i] === 0) {
          const y = (i / W) | 0;
          if (y < HALF_H) {
            blurTemp[i4] = 88; blurTemp[i4 + 1] = 128; blurTemp[i4 + 2] = 178; blurTemp[i4 + 3] = 255;
          } else {
            blurTemp[i4] = 56; blurTemp[i4 + 1] = 84; blurTemp[i4 + 2] = 60; blurTemp[i4 + 3] = 255;
          }
        } else {
          blurTemp[i4] = l1Color[i4]; blurTemp[i4 + 1] = l1Color[i4 + 1]; blurTemp[i4 + 2] = l1Color[i4 + 2]; blurTemp[i4 + 3] = 255;
          l1Reused++;
        }
      }
      applySpinBlur(blurTemp, rightData, Math.min(8, angularSpeed * 1.6));
      rDepth.set(l1Depth);
    } else {
      if (state.bowstringTense) {
        state.bowstringTense = false;
        takeSnapshot(camBasis);
        l1Depth.fill(INF_DEPTH + 1);
        l1Valid.fill(0);
        splatAnchoredLayer(
          camBasis, snap1Color, snap1Depth, snap1WX, snap1WY, snap1WZ, null,
          l1Color, l1Depth, l1Valid, l1WX, l1WY, l1WZ, 1
        );
      }

      // Copy Layer 1 warp into Right working buffers
      rColor.set(l1Color);
      rDepth.set(l1Depth);
      rValid.set(l1Valid);
      rWX.set(l1WX);
      rWY.set(l1WY);
      rWZ.set(l1WZ);

      // Layer 2 Ready-State LDI Splatting (World-Anchored — NEVER leaks stale camera!)
      if (state.ldiEnabled) {
        splatAnchoredLayer(
          camBasis, snap2Color, snap2Depth, snap2WX, snap2WY, snap2WZ, snap2Valid,
          rColor, rDepth, rValid, rWX, rWY, rWZ, 2
        );
      }

      // Count remaining holes & dirty 8x8 tiles
      dirtyTiles.fill(0);
      let holePixels = 0;
      for (let ty = 0; ty < TILES_Y; ty++) {
        const y0 = ty * TILE_SIZE;
        for (let tx = 0; tx < TILES_X; tx++) {
          const x0 = tx * TILE_SIZE;
          let tileHasHole = false;
          for (let dy = 0; dy < TILE_SIZE; dy++) {
            const row = (y0 + dy) * W + x0;
            for (let dx = 0; dx < TILE_SIZE; dx++) {
              if (rValid[row + dx] === 0) {
                holePixels++;
                tileHasHole = true;
              }
            }
          }
          if (tileHasHole) {
            dirtyTiles[ty * TILES_X + tx] = 1;
            dirtyTileIdxList[dirtyTileCount] = ty * TILES_X + tx;
            dirtyTileCount++;
          }
        }
      }

      const holeRatio = holePixels / TOTAL_PIXELS;
      state.framesSinceSnap++;
      state.frameParity ^= 1;
      const cacheExpired = state.cacheMaxFrames < 120 && state.framesSinceSnap >= state.cacheMaxFrames;

      if (!state.spiderMode && ((state.autoSnap && holeRatio >= state.snapThreshold) || cacheExpired)) {
        takeSnapshot(camBasis);
        rightData.set(snap1Color);
        rDepth.set(snap1Depth);
        l1Reused = 0;
        l2Surfaced = 0;
        suppPixels = TOTAL_PIXELS;
        dirtyTileCount = TOTAL_TILES;
      } else {
        // Composite L1 + L2 into rightData & cleanStaticColor
        const hl = state.highlightSupp;
        for (let i = 0; i < TOTAL_PIXELS; i++) {
          const i4 = i * 4;
          const v = rValid[i];
          if (v === 1) {
            const cr = rColor[i4], cg = rColor[i4 + 1], cb = rColor[i4 + 2];
            cleanStaticColor[i4] = cr; cleanStaticColor[i4 + 1] = cg; cleanStaticColor[i4 + 2] = cb; cleanStaticColor[i4 + 3] = 255;
            rightData[i4] = cr; rightData[i4 + 1] = cg; rightData[i4 + 2] = cb; rightData[i4 + 3] = 255;
            l1Reused++;
          } else if (v === 2) {
            const cr = rColor[i4], cg = rColor[i4 + 1], cb = rColor[i4 + 2];
            cleanStaticColor[i4] = cr; cleanStaticColor[i4 + 1] = cg; cleanStaticColor[i4 + 2] = cb; cleanStaticColor[i4 + 3] = 255;
            if (hl) {
              rightData[i4] = Math.min(255, (cr * 0.5 + 88) | 0);
              rightData[i4 + 1] = Math.min(255, (cg * 0.5 + 58) | 0);
              rightData[i4 + 2] = Math.min(255, (cb * 0.5 + 140) | 0);
              rightData[i4 + 3] = 255;
            } else {
              rightData[i4] = cr; rightData[i4 + 1] = cg; rightData[i4 + 2] = cb; rightData[i4 + 3] = 255;
            }
            l2Surfaced++;
          } else {
            cleanStaticColor[i4] = 88; cleanStaticColor[i4 + 1] = 128; cleanStaticColor[i4 + 2] = 178; cleanStaticColor[i4 + 3] = 255;
            rightData[i4] = 108; rightData[i4 + 1] = 28; rightData[i4 + 2] = 72; rightData[i4 + 3] = 255;
          }
        }

        const writeSupp = (px, py, idx) => {
          const i4 = idx * 4;
          rDepth[idx] = traceAnchoredPixel(camBasis, px, py, cleanStaticColor, rWX, rWY, rWZ, idx);
          rValid[idx] = 1;
          const cr = cleanStaticColor[i4], cg = cleanStaticColor[i4 + 1], cb = cleanStaticColor[i4 + 2];
          if (hl) {
            rightData[i4] = (cr * 0.45 + 30) | 0;
            rightData[i4 + 1] = Math.min(255, (cg * 0.45 + 145) | 0);
            rightData[i4 + 2] = (cb * 0.45 + 95) | 0;
          } else {
            rightData[i4] = cr; rightData[i4 + 1] = cg; rightData[i4 + 2] = cb;
          }
          rightData[i4 + 3] = 255;
        };

        if (state.algo === "tiled" || state.algo === "foveated") {
          if (state.algo === "foveated" && dirtyTileCount > 1) {
            const cxTile = (TILES_X - 1) * 0.5;
            const cyTile = (TILES_Y - 1) * 0.5;
            for (let k = 0; k < dirtyTileCount; k++) {
              const tIdx = dirtyTileIdxList[k];
              const tx = tIdx % TILES_X;
              const ty = (tIdx / TILES_X) | 0;
              dirtyTileDistList[k] = (tx - cxTile) * (tx - cxTile) + (ty - cyTile) * (ty - cyTile);
            }
            // Fast insertion sort for small/medium tile counts
            for (let i = 1; i < dirtyTileCount; i++) {
              const d = dirtyTileDistList[i];
              const ti = dirtyTileIdxList[i];
              let j = i - 1;
              while (j >= 0 && dirtyTileDistList[j] > d) {
                dirtyTileDistList[j + 1] = dirtyTileDistList[j];
                dirtyTileIdxList[j + 1] = dirtyTileIdxList[j];
                j--;
              }
              dirtyTileDistList[j + 1] = d;
              dirtyTileIdxList[j + 1] = ti;
            }
          }

          const maxTiles = Math.ceil(dirtyTileCount * state.suppRate);
          for (let k = 0; k < maxTiles; k++) {
            const tIdx = dirtyTileIdxList[k];
            const tx = tIdx % TILES_X;
            const ty = (tIdx / TILES_X) | 0;
            const x0 = tx * TILE_SIZE;
            const y0 = ty * TILE_SIZE;
            for (let dy = 0; dy < TILE_SIZE; dy++) {
              const py = y0 + dy;
              const row = py * W;
              for (let dx = 0; dx < TILE_SIZE; dx++) {
                const px = x0 + dx;
                const idx = row + px;
                if (rValid[idx] === 0) {
                  writeSupp(px, py, idx);
                  suppPixels++;
                }
              }
            }
          }
        } else if (state.algo === "checkerboard") {
          const maxSupp = Math.ceil(holePixels * state.suppRate);
          for (let py = 0; py < H && suppPixels < maxSupp; py++) {
            const row = py * W;
            for (let px = 0; px < W && suppPixels < maxSupp; px++) {
              const idx = row + px;
              if (rValid[idx] === 0) {
                if (((px + py) & 1) === state.frameParity) {
                  writeSupp(px, py, idx);
                  suppPixels++;
                } else if (px > 0) {
                  const i4 = idx * 4;
                  const prev4 = i4 - 4;
                  cleanStaticColor[i4] = cleanStaticColor[prev4];
                  cleanStaticColor[i4 + 1] = cleanStaticColor[prev4 + 1];
                  cleanStaticColor[i4 + 2] = cleanStaticColor[prev4 + 2];
                  rightData[i4] = rightData[prev4];
                  rightData[i4 + 1] = rightData[prev4 + 1];
                  rightData[i4 + 2] = rightData[prev4 + 2];
                }
              }
            }
          }
        } else {
          const maxSupp = Math.ceil(holePixels * state.suppRate);
          for (let py = 0; py < H && suppPixels < maxSupp; py++) {
            const row = py * W;
            for (let px = 0; px < W && suppPixels < maxSupp; px++) {
              const idx = row + px;
              if (rValid[idx] === 0) {
                writeSupp(px, py, idx);
                suppPixels++;
              }
            }
          }
        }

        // SPIDER MODE: Rolling 1/16th tile refresh + Promote World-Anchored Cache!
        if (state.spiderMode) {
          const rollingBatch = Math.ceil(TOTAL_TILES / 16);
          for (let k = 0; k < rollingBatch; k++) {
            const tileIdx = (state.spiderCursor + k) % TOTAL_TILES;
            const tx = tileIdx % TILES_X;
            const ty = (tileIdx / TILES_X) | 0;
            const x0 = tx * TILE_SIZE;
            const y0 = ty * TILE_SIZE;
            for (let dy = 0; dy < TILE_SIZE; dy++) {
              const py = y0 + dy;
              const row = py * W;
              for (let dx = 0; dx < TILE_SIZE; dx++) {
                const px = x0 + dx;
                const idx = row + px;
                const i4 = idx * 4;
                rDepth[idx] = traceAnchoredPixel(camBasis, px, py, cleanStaticColor, rWX, rWY, rWZ, idx);
                rValid[idx] = 1;
                rightData[i4] = cleanStaticColor[i4];
                rightData[i4 + 1] = cleanStaticColor[i4 + 1];
                rightData[i4 + 2] = cleanStaticColor[i4 + 2];
                rightData[i4 + 3] = 255;
              }
            }
          }
          state.spiderCursor = (state.spiderCursor + rollingBatch) % TOTAL_TILES;

          // Promote ONLY valid world-anchored pixels into snap1 (zero drift, zero stale leaks!)
          snap1Color.set(cleanStaticColor);
          snap1Depth.set(rDepth);
          snap1WX.set(rWX);
          snap1WY.set(rWY);
          snap1WZ.set(rWZ);
        }
      }
    }

    if (state.dynamicObj) {
      renderDynamicDrone(camBasis, timeSec, rightData, rDepth);
    }

    const rightMs = warpL1Ms + (performance.now() - tRightStart);
    state.smoothedLeftMs = state.smoothedLeftMs === 0 ? leftMs : state.smoothedLeftMs * 0.82 + leftMs * 0.18;
    state.smoothedRightMs = state.smoothedRightMs === 0 ? rightMs : state.smoothedRightMs * 0.82 + rightMs * 0.18;

    frameHistory[graphHead] = rightMs;
    graphHead = (graphHead + 1) % GRAPH_LEN;
    if (graphCount < GRAPH_LEN) graphCount++;
    drawFrameGraph();

    leftCtx.putImageData(leftImage, 0, 0);
    rightCtx.putImageData(rightImage, 0, 0);

    updateHUD(leftHolePixels, l1Reused, l2Surfaced, suppPixels, dirtyTileCount, isFastSpin, dt);
    requestAnimationFrame(frame);
  }

  // =========================================================================
  // Camera Movement & Demos
  // =========================================================================
  function updateCamera(dt, timeSec) {
    if (state.flickDemo) {
      state.flickTimer += dt;
      if (state.flickTimer < 0.35) {
        cam.yaw += dt * 9.2;
      } else if (state.flickTimer < 0.85) {
        // Hold steady
      } else if (state.flickTimer < 1.2) {
        cam.yaw -= dt * 9.2;
      } else {
        cam.yaw = DEFAULT_CAM.yaw;
        state.flickDemo = false;
        btnFlickDemo.classList.remove("active-demo");
      }
      return;
    }

    if (state.peekDemo) {
      cam.x = Math.sin(timeSec * 1.15) * 1.9;
      cam.z = 4.35 - Math.abs(Math.sin(timeSec * 1.15)) * 0.55;
      cam.yaw = -cam.x * 0.14;
      return;
    }

    const speed = 2.6 * dt;
    const fx = Math.sin(cam.yaw);
    const fz = -Math.cos(cam.yaw);
    const rx = Math.cos(cam.yaw);
    const rz = Math.sin(cam.yaw);

    if (keys["KeyW"] || keys["ArrowUp"]) { cam.x += fx * speed; cam.z += fz * speed; }
    if (keys["KeyS"] || keys["ArrowDown"]) { cam.x -= fx * speed; cam.z -= fz * speed; }
    if (keys["KeyD"] || keys["ArrowRight"]) { cam.x += rx * speed; cam.z += rz * speed; }
    if (keys["KeyA"] || keys["ArrowLeft"]) { cam.x -= rx * speed; cam.z -= rz * speed; }

    cam.x = Math.max(-5.5, Math.min(5.5, cam.x));
    cam.z = Math.max(-0.2, Math.min(7.5, cam.z));
  }

  // =========================================================================
  // Live Stutter Monitor Graph
  // =========================================================================
  function drawFrameGraph() {
    const gw = graphCanvas.width;
    const gh = graphCanvas.height;
    graphCtx.fillStyle = "#080c14";
    graphCtx.fillRect(0, 0, gw, gh);

    let peak = 0;
    let sum = 0;
    for (let i = 0; i < graphCount; i++) {
      const v = frameHistory[i];
      if (v > peak) peak = v;
      sum += v;
    }
    const maxScale = Math.max(35, peak * 1.15);

    const y60 = gh - (16.6 / maxScale) * (gh - 8) - 4;
    graphCtx.strokeStyle = "rgba(56, 189, 248, 0.28)";
    graphCtx.setLineDash([4, 4]);
    graphCtx.beginPath();
    graphCtx.moveTo(0, y60);
    graphCtx.lineTo(gw, y60);
    graphCtx.stroke();
    graphCtx.setLineDash([]);

    const barW = gw / GRAPH_LEN;
    for (let i = 0; i < graphCount; i++) {
      const idx = (graphHead - graphCount + i + GRAPH_LEN) % GRAPH_LEN;
      const ms = frameHistory[idx];
      const h = Math.max(2, (ms / maxScale) * (gh - 8));
      if (ms > 32) {
        graphCtx.fillStyle = "#f43f8e";
      } else if (ms > 16.6) {
        graphCtx.fillStyle = "#fbbf24";
      } else {
        graphCtx.fillStyle = state.spiderMode ? "#34d399" : "#38bdf8";
      }
      graphCtx.fillRect(i * barW, gh - h, Math.max(1, barW - 1), h);
    }

    if (hudTick % 3 === 0 && graphCount > 0) {
      graphAvg.textContent = `${(sum / graphCount).toFixed(1)} ms`;
      graphPeak.textContent = `${peak.toFixed(1)} ms`;
    }
  }

  // =========================================================================
  // Telemetry & Badges
  // =========================================================================
  let hudTick = 0;
  function updateHUD(leftHolePixels, l1Reused, l2Surfaced, suppPixels, dirtyTileCount, isFastSpin, dt) {
    if (state.shutterFlashTimer > 0) {
      state.shutterFlashTimer -= dt;
      if (state.shutterFlashTimer <= 0) {
        shutterBadge.textContent = "SHUTTER: READY";
        shutterBadge.className = "pill pill-idle";
      }
    }

    if (state.spiderMode) {
      spiderBadge.textContent = "CACHE: SPIDER ROLLING";
      spiderBadge.className = "pill pill-active-green";
    } else {
      spiderBadge.textContent = "CACHE: KEYFRAME SNAP";
      spiderBadge.className = "pill pill-idle";
    }

    if (state.ldiEnabled) {
      ldiBadge.textContent = "LDI: 2-LAYER READY-STATE";
      ldiBadge.className = "pill pill-active-violet";
    } else {
      ldiBadge.textContent = "LDI: 1-LAYER";
      ldiBadge.className = "pill pill-idle";
    }

    if (isFastSpin) {
      spinBadge.textContent = "BOWSTRING: TENSE (2D BLUR)";
      spinBadge.className = "pill pill-active-amber";
    } else {
      spinBadge.textContent = "BOWSTRING: RELAXED";
      spinBadge.className = "pill pill-idle";
    }

    hudTick++;
    if (hudTick % 3 !== 0) return;

    const leftHolePct = (leftHolePixels / TOTAL_PIXELS) * 100;
    const l1Pct = (l1Reused / TOTAL_PIXELS) * 100;
    const l2Pct = (l2Surfaced / TOTAL_PIXELS) * 100;
    const suppPct = (suppPixels / TOTAL_PIXELS) * 100;
    const tilesPct = (dirtyTileCount / TOTAL_TILES) * 100;

    hudLeftMs.textContent = `${state.smoothedLeftMs.toFixed(2)} ms`;
    hudLeftHoles.textContent = state.leftMode === "full" ? "0% (Full)" : `${leftHolePct.toFixed(1)}%`;

    hudReused.textContent = `${l1Pct.toFixed(1)}%`;
    hudLdi.textContent = `${l2Pct.toFixed(1)}%`;
    hudSupp.textContent = `${suppPct.toFixed(1)}%`;
    hudMs.textContent = `${state.smoothedRightMs.toFixed(2)} ms`;

    const refFullMs = state.leftMode === "full" ? state.smoothedLeftMs : state.lastFullMs;
    const speedup = refFullMs / Math.max(0.05, state.smoothedRightMs);
    hudSpeedup.textContent = isFastSpin ? "Bowstring Blur" : `~${speedup.toFixed(1)}× vs full`;

    metricReused.textContent = `${l1Pct.toFixed(1)}%`;
    barReused.style.width = `${l1Pct.toFixed(1)}%`;

    metricLdi.textContent = `${l2Pct.toFixed(1)}%`;
    barLdi.style.width = `${Math.min(100, l2Pct * 3).toFixed(1)}%`;

    metricSupp.textContent = `${suppPct.toFixed(1)}%`;
    barSupp.style.width = `${suppPct.toFixed(1)}%`;

    metricRam.textContent = state.ldiEnabled ? "2.65 MB" : "1.33 MB";
    metricRamSub.textContent = state.ldiEnabled ? "2-Layer World-Anchored LDI" : "1-Layer World-Anchored";

    metricTiles.textContent = `${dirtyTileCount} / ${TOTAL_TILES}`;
    metricTilesPct.textContent = `${tilesPct.toFixed(1)}% of screen`;
  }

  // =========================================================================
  // Pointer Drag (Synced across BOTH Left and Right Canvases)
  // =========================================================================
  function bindDrag(el) {
    el.addEventListener("pointerdown", (e) => {
      isDragging = true;
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
      el.setPointerCapture(e.pointerId);
      if (state.peekDemo) {
        state.peekDemo = false;
        btnPeekDemo.classList.remove("active-demo");
      }
    });
    el.addEventListener("pointermove", (e) => {
      if (!isDragging) return;
      const dx = e.clientX - lastMouseX;
      const dy = e.clientY - lastMouseY;
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
      cam.yaw += dx * 0.0065;
      cam.pitch = Math.max(-0.65, Math.min(0.65, cam.pitch - dy * 0.0045));
    });
    el.addEventListener("pointerup", () => { isDragging = false; });
    el.addEventListener("pointercancel", () => { isDragging = false; });
  }
  bindDrag(leftWrapper);
  bindDrag(rightWrapper);

  // =========================================================================
  // Keyboard & UI Controls
  // =========================================================================
  window.addEventListener("keydown", (e) => {
    keys[e.code] = true;
    if (e.code === "Space") {
      e.preventDefault();
      updateCameraBasis(cam, camBasis);
      takeSnapshot(camBasis);
    }
    if (["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) {
      if (state.peekDemo) {
        state.peekDemo = false;
        btnPeekDemo.classList.remove("active-demo");
      }
    }
  });
  window.addEventListener("keyup", (e) => { keys[e.code] = false; });

  selLeftMode.addEventListener("change", () => {
    state.leftMode = selLeftMode.value;
    leftTitle.textContent = state.leftMode === "full"
      ? "Reference: Full Live Render (100% Brute Force)"
      : "Reference: Warp Only (Raw Holes)";
  });

  btnSnap.addEventListener("click", () => {
    updateCameraBasis(cam, camBasis);
    takeSnapshot(camBasis);
  });

  btnReset.addEventListener("click", () => {
    Object.assign(cam, DEFAULT_CAM);
    prevYaw = cam.yaw;
    state.peekDemo = false;
    state.flickDemo = false;
    btnPeekDemo.classList.remove("active-demo");
    btnFlickDemo.classList.remove("active-demo");
    updateCameraBasis(cam, camBasis);
    takeSnapshot(camBasis);
  });

  btnPeekDemo.addEventListener("click", () => {
    state.peekDemo = !state.peekDemo;
    state.flickDemo = false;
    btnFlickDemo.classList.remove("active-demo");
    btnPeekDemo.classList.toggle("active-demo", state.peekDemo);
    if (state.peekDemo) {
      Object.assign(cam, DEFAULT_CAM);
      updateCameraBasis(cam, camBasis);
      takeSnapshot(camBasis);
    }
  });

  btnFlickDemo.addEventListener("click", () => {
    state.flickDemo = true;
    state.flickTimer = 0;
    state.peekDemo = false;
    btnPeekDemo.classList.remove("active-demo");
    btnFlickDemo.classList.add("active-demo");
  });

  chkSpider.addEventListener("change", () => {
    state.spiderMode = chkSpider.checked;
    if (!state.spiderMode) {
      updateCameraBasis(cam, camBasis);
      takeSnapshot(camBasis);
    }
  });

  chkLdi.addEventListener("change", () => {
    state.ldiEnabled = chkLdi.checked;
    updateCameraBasis(cam, camBasis);
    takeSnapshot(camBasis);
  });

  chkHighlight.addEventListener("change", () => { state.highlightSupp = chkHighlight.checked; });
  chkBowstring.addEventListener("change", () => { state.bowstring = chkBowstring.checked; });
  chkDynamic.addEventListener("change", () => { state.dynamicObj = chkDynamic.checked; });
  chkAutoSnap.addEventListener("change", () => { state.autoSnap = chkAutoSnap.checked; });

  selAlgo.addEventListener("change", () => { state.algo = selAlgo.value; });

  rngSuppRate.addEventListener("input", () => {
    state.suppRate = Number(rngSuppRate.value) / 100;
    valSuppRate.textContent = `${rngSuppRate.value}%`;
  });

  rngCacheRate.addEventListener("input", () => {
    const v = Number(rngCacheRate.value);
    state.cacheMaxFrames = v;
    valCacheRate.textContent = v >= 120 ? "∞ (Hold)" : `${v} frames`;
  });

  rngFlashSens.addEventListener("input", () => {
    const v = Number(rngFlashSens.value);
    state.flashSensitivity = v / 100;
    valFlashSens.textContent = `${v}%`;
  });

  rngThreshold.addEventListener("input", () => {
    state.snapThreshold = Number(rngThreshold.value) / 100;
    valThreshold.textContent = `${rngThreshold.value}%`;
  });

  // Boot!
  requestAnimationFrame(frame);
})();
