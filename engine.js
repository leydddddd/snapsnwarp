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
  // Framebuffers & 2-Layer Snapshot Storage (LDI)
  // =========================================================================
  const leftImage = leftCtx.createImageData(W, H);
  const leftData = leftImage.data;

  const rightImage = rightCtx.createImageData(W, H);
  const rightData = rightImage.data;

  const depthImage = depthCtx.createImageData(W, H);
  const depthData = depthImage.data;

  // Layer 1 (Front Surface Snapshot)
  const snap1Color = new Uint8ClampedArray(TOTAL_PIXELS * 4);
  const snap1Depth = new Float32Array(TOTAL_PIXELS);

  // Layer 2 (Hidden Ready-State Back Layer behind foreground geometry!)
  const snap2Color = new Uint8ClampedArray(TOTAL_PIXELS * 4);
  const snap2Depth = new Float32Array(TOTAL_PIXELS);
  const snap2Valid = new Uint8Array(TOTAL_PIXELS);

  let snapCam = null;
  let snapCount = 0;

  // Working buffers for Layer 1 warp (used by Left Warp-Only + Right base)
  const l1Color = new Uint8ClampedArray(TOTAL_PIXELS * 4);
  const l1Depth = new Float32Array(TOTAL_PIXELS);
  const l1Valid = new Uint8Array(TOTAL_PIXELS);

  // Working buffers for Right screen (Layer 1 + optional Layer 2 Ready-State)
  const rColor = new Uint8ClampedArray(TOTAL_PIXELS * 4);
  const rDepth = new Float32Array(TOTAL_PIXELS);
  const rValid = new Uint8Array(TOTAL_PIXELS); // 0 = hole, 1 = L1 reused, 2 = L2 ready-state
  const cleanStaticColor = new Uint8ClampedArray(TOTAL_PIXELS * 4); // Un-tinted static cache for Spider Mode
  const leftDepthBuf = new Float32Array(TOTAL_PIXELS);
  const dirtyTiles = new Uint8Array(TOTAL_TILES);
  const blurTemp = new Uint8ClampedArray(TOTAL_PIXELS * 4);

  // Frame-time history for the live Stutter Monitor graph
  const GRAPH_LEN = 140;
  const frameHistory = new Float32Array(GRAPH_LEN);
  let graphHead = 0;
  let graphCount = 0;

  // Precomputed screen-space ray coordinates
  const ndcXTable = new Float32Array(W);
  const ndcYTable = new Float32Array(H);
  for (let x = 0; x < W; x++) {
    ndcXTable[x] = (((x + 0.5) / W) * 2 - 1) * ASPECT * TAN_HALF_FOV;
  }
  for (let y = 0; y < H; y++) {
    ndcYTable[y] = (1 - ((y + 0.5) / H) * 2) * TAN_HALF_FOV;
  }

  // =========================================================================
  // State & Controls
  // =========================================================================
  const state = {
    leftMode: "warp-only", // "warp-only" | "full"
    algo: "tiled",         // "tiled" | "foveated" | "checkerboard" | "exact"
    spiderMode: false,     // Rolling Cache Accumulation (eliminates Stop-The-World snapshot spikes!)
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

  // Input state
  const keys = Object.create(null);
  let isDragging = false;
  let lastMouseX = 0;
  let lastMouseY = 0;

  // =========================================================================
  // 3D Scene Definition (Half-Wall + Tree Behind It + Side Props)
  // =========================================================================
  const SUN_DIR = normalize3(0.55, 0.78, 0.35);

  const boxes = [
    // 0: The iconic Half-Wall right in front of the viewer
    { minX: -1.65, maxX: 1.65, minY: 0.0,  maxY: 1.32, minZ: 0.85,  maxZ: 1.35, mat: "wall" },
    // 1: Half-wall stone cap
    { minX: -1.72, maxX: 1.72, minY: 1.32, maxY: 1.44, minZ: 0.78,  maxZ: 1.42, mat: "cap" },
    // 2: Tree trunk (hidden behind the half-wall from start!)
    { minX: -0.26, maxX: 0.26, minY: 0.0,  maxY: 2.35, minZ: -1.65, maxZ: -1.13, mat: "trunk" },
    // 3: Left crate
    { minX: -3.2,  maxX: -2.2, minY: 0.0,  maxY: 1.0,  minZ: -0.8,  maxZ: 0.2,  mat: "crate" },
    // 4: Right concrete pillar
    { minX: 2.4,   maxX: 3.1,  minY: 0.0,  maxY: 3.2,  minZ: -1.9,  maxZ: -1.2, mat: "pillar" },
    // 5: Distant second tree trunk
    { minX: -4.1,  maxX: -3.7, minY: 0.0,  maxY: 2.2,  minZ: -5.8,  maxZ: -5.4, mat: "trunk" },
  ];

  const spheres = [
    { x: 0.0,   y: 2.75, z: -1.39, r: 1.08, mat: "leaf1" },
    { x: -0.78, y: 2.35, z: -1.25, r: 0.78, mat: "leaf2" },
    { x: 0.82,  y: 2.42, z: -1.48, r: 0.82, mat: "leaf2" },
    { x: 0.08,  y: 3.45, z: -1.35, r: 0.72, mat: "leaf3" },
    { x: -3.9,  y: 2.8,  z: -5.6,  r: 1.15, mat: "leaf2" },
  ];

  const drone = { x: 0, y: 2.1, z: -0.2, r: 0.24 };

  // =========================================================================
  // Math Helpers
  // =========================================================================
  function normalize3(x, y, z) {
    const inv = 1 / Math.hypot(x, y, z);
    return { x: x * inv, y: y * inv, z: z * inv };
  }

  function buildCameraBasis(c) {
    const cy = Math.cos(c.yaw);
    const sy = Math.sin(c.yaw);
    const cp = Math.cos(c.pitch);
    const sp = Math.sin(c.pitch);

    const fx = sy * cp;
    const fy = sp;
    const fz = -cy * cp;

    const rx = cy;
    const ry = 0;
    const rz = sy;

    const ux = ry * fz - rz * fy;
    const uy = rz * fx - rx * fz;
    const uz = rx * fy - ry * fx;

    return { x: c.x, y: c.y, z: c.z, yaw: c.yaw, pitch: c.pitch, fx, fy, fz, rx, ry, rz, ux, uy, uz };
  }

  // =========================================================================
  // Analytic Ray Intersection & Shading (Supports Multi-Layer LDI!)
  // =========================================================================
  function intersectBox(ox, oy, oz, dx, dy, dz, b, minT, maxT) {
    let tmin = minT;
    let tmax = maxT;
    let nx = 0, ny = 0, nz = 0;

    if (Math.abs(dx) < 1e-8) {
      if (ox < b.minX || ox > b.maxX) return null;
    } else {
      const invD = 1 / dx;
      let t1 = (b.minX - ox) * invD;
      let t2 = (b.maxX - ox) * invD;
      let sign = -1;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; sign = 1; }
      if (t1 > tmin) { tmin = t1; nx = sign; ny = 0; nz = 0; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return null;
    }

    if (Math.abs(dy) < 1e-8) {
      if (oy < b.minY || oy > b.maxY) return null;
    } else {
      const invD = 1 / dy;
      let t1 = (b.minY - oy) * invD;
      let t2 = (b.maxY - oy) * invD;
      let sign = -1;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; sign = 1; }
      if (t1 > tmin) { tmin = t1; nx = 0; ny = sign; nz = 0; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return null;
    }

    if (Math.abs(dz) < 1e-8) {
      if (oz < b.minZ || oz > b.maxZ) return null;
    } else {
      const invD = 1 / dz;
      let t1 = (b.minZ - oz) * invD;
      let t2 = (b.maxZ - oz) * invD;
      let sign = -1;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; sign = 1; }
      if (t1 > tmin) { tmin = t1; nx = 0; ny = 0; nz = sign; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return null;
    }

    if (tmin <= minT) return null;
    return { t: tmin, nx, ny, nz, mat: b.mat };
  }

  function intersectSphere(ox, oy, oz, dx, dy, dz, s, minT, maxT) {
    const lx = ox - s.x;
    const ly = oy - s.y;
    const lz = oz - s.z;
    const b = lx * dx + ly * dy + lz * dz;
    const c = lx * lx + ly * ly + lz * lz - s.r * s.r;
    const disc = b * b - c;
    if (disc < 0) return null;
    const t = -b - Math.sqrt(disc);
    if (t <= minT || t >= maxT) return null;
    const invR = 1 / s.r;
    return { t, nx: (ox + dx * t - s.x) * invR, ny: (oy + dy * t - s.y) * invR, nz: (oz + dz * t - s.z) * invR, mat: s.mat };
  }

  function isInShadow(px, py, pz) {
    const ox = px + SUN_DIR.x * 0.02;
    const oy = py + SUN_DIR.y * 0.02;
    const oz = pz + SUN_DIR.z * 0.02;
    for (let i = 0; i < boxes.length; i++) {
      if (intersectBox(ox, oy, oz, SUN_DIR.x, SUN_DIR.y, SUN_DIR.z, boxes[i], 0.001, 20)) return true;
    }
    for (let i = 0; i < spheres.length; i++) {
      if (intersectSphere(ox, oy, oz, SUN_DIR.x, SUN_DIR.y, SUN_DIR.z, spheres[i], 0.001, 20)) return true;
    }
    return false;
  }

  function shadeHit(ox, oy, oz, dx, dy, dz, hit, dstColor, idx4) {
    if (!hit) {
      const tSky = Math.max(0, Math.min(1, dy * 1.4 + 0.15));
      let r = 135 * (1 - tSky) + 26 * tSky;
      let g = 178 * (1 - tSky) + 64 * tSky;
      let b = 225 * (1 - tSky) + 128 * tSky;
      const sunDot = dx * SUN_DIR.x + dy * SUN_DIR.y + dz * SUN_DIR.z;
      if (sunDot > 0.96) {
        const glow = Math.pow((sunDot - 0.96) / 0.04, 2);
        r = Math.min(255, r + glow * 160);
        g = Math.min(255, g + glow * 145);
        b = Math.min(255, b + glow * 100);
      }
      dstColor[idx4] = r;
      dstColor[idx4 + 1] = g;
      dstColor[idx4 + 2] = b;
      dstColor[idx4 + 3] = 255;
      return;
    }

    const hx = ox + dx * hit.t;
    const hy = oy + dy * hit.t;
    const hz = oz + dz * hit.t;

    let ar = 180, ag = 180, ab = 180;
    if (hit.mat === "ground") {
      const checker = (Math.floor(hx * 1.2) + Math.floor(hz * 1.2)) & 1;
      ar = checker ? 62 : 52;
      ag = checker ? 94 : 80;
      ab = checker ? 64 : 55;
    } else if (hit.mat === "wall") {
      const row = Math.floor(hy * 5.0);
      const col = Math.floor((hx + hz) * 2.5 + (row & 1) * 0.5);
      const mortar = (hy * 5.0 - row) < 0.1 || ((hx + hz) * 2.5 + (row & 1) * 0.5 - col) < 0.08;
      if (mortar) {
        ar = 105; ag = 108; ab = 115;
      } else {
        const shade = ((row * 17 + col * 31) & 3) * 7;
        ar = 148 + shade; ag = 132 + shade; ab = 122 + shade;
      }
    } else if (hit.mat === "cap") {
      ar = 175; ag = 178; ab = 185;
    } else if (hit.mat === "trunk") {
      const bark = Math.sin(hx * 28 + hz * 28) * 10;
      ar = 106 + bark; ag = 72 + bark * 0.6; ab = 48 + bark * 0.4;
    } else if (hit.mat === "leaf1") {
      ar = 44; ag = 136; ab = 68;
    } else if (hit.mat === "leaf2") {
      ar = 56; ag = 156; ab = 78;
    } else if (hit.mat === "leaf3") {
      ar = 78; ag = 176; ab = 88;
    } else if (hit.mat === "crate") {
      ar = 184; ag = 122; ab = 70;
    } else if (hit.mat === "pillar") {
      ar = 122; ag = 134; ab = 152;
    }

    const ndl = Math.max(0, hit.nx * SUN_DIR.x + hit.ny * SUN_DIR.y + hit.nz * SUN_DIR.z);
    const shadow = ndl > 0.01 && isInShadow(hx, hy, hz) ? 0.35 : 1.0;
    const diff = ndl * 0.78 * shadow;
    const fog = Math.min(0.65, (hit.t * hit.t) / 1400);

    const r = (ar * (0.34 + diff)) * (1 - fog) + 120 * fog;
    const g = (ag * (0.34 + diff)) * (1 - fog) + 158 * fog;
    const b = (ab * (0.34 + diff)) * (1 - fog) + 205 * fog;

    dstColor[idx4] = r > 255 ? 255 : r;
    dstColor[idx4 + 1] = g > 255 ? 255 : g;
    dstColor[idx4 + 2] = b > 255 ? 255 : b;
    dstColor[idx4 + 3] = 255;
  }

  function findClosestHit(ox, oy, oz, dx, dy, dz, minT, skipBoxIdx, skipSphereIdx) {
    let bestT = 65.0;
    let hit = null;

    if (dy < -1e-5) {
      const tg = -oy / dy;
      if (tg > minT && tg < bestT) {
        bestT = tg;
        hit = { t: tg, nx: 0, ny: 1, nz: 0, mat: "ground", kind: "ground", idx: -1 };
      }
    }

    for (let i = 0; i < boxes.length; i++) {
      if (i === skipBoxIdx) continue;
      // Treat wall (0) and cap (1) together when skipping the half-wall for Layer 2
      if (skipBoxIdx === 0 && i === 1) continue;
      if (skipBoxIdx === 1 && i === 0) continue;
      const h = intersectBox(ox, oy, oz, dx, dy, dz, boxes[i], minT, bestT);
      if (h) {
        bestT = h.t;
        hit = { ...h, kind: "box", idx: i };
      }
    }

    for (let i = 0; i < spheres.length; i++) {
      if (i === skipSphereIdx) continue;
      const h = intersectSphere(ox, oy, oz, dx, dy, dz, spheres[i], minT, bestT);
      if (h) {
        bestT = h.t;
        hit = { ...h, kind: "sphere", idx: i };
      }
    }

    return hit;
  }

  // Single-layer raycast (for supplementing or full baseline)
  function traceStaticPixel(basis, px, py, dstColor, idx4) {
    const sx = ndcXTable[px];
    const sy = ndcYTable[py];
    const rdx = basis.fx + basis.rx * sx + basis.ux * sy;
    const rdy = basis.fy + basis.ry * sx + basis.uy * sy;
    const rdz = basis.fz + basis.rz * sx + basis.uz * sy;
    const invLen = 1 / Math.hypot(rdx, rdy, rdz);
    const dx = rdx * invLen, dy = rdy * invLen, dz = rdz * invLen;

    const hit = findClosestHit(basis.x, basis.y, basis.z, dx, dy, dz, 0.001, -1, -1);
    shadeHit(basis.x, basis.y, basis.z, dx, dy, dz, hit, dstColor, idx4);
    return hit ? hit.t * invLen : INF_DEPTH;
  }

  // =========================================================================
  // Take a Snapshot (1-Layer or 2-Layer Ready-State LDI!)
  // =========================================================================
  function takeSnapshot(basis) {
    const t0 = performance.now();
    snap2Valid.fill(0);

    for (let y = 0; y < H; y++) {
      const sy = ndcYTable[y];
      for (let x = 0; x < W; x++) {
        const idx = y * W + x;
        const i4 = idx * 4;
        const sx = ndcXTable[x];

        const rdx = basis.fx + basis.rx * sx + basis.ux * sy;
        const rdy = basis.fy + basis.ry * sx + basis.uy * sy;
        const rdz = basis.fz + basis.rz * sx + basis.uz * sy;
        const invLen = 1 / Math.hypot(rdx, rdy, rdz);
        const dx = rdx * invLen, dy = rdy * invLen, dz = rdz * invLen;

        // Layer 1 (Front surface)
        const hit1 = findClosestHit(basis.x, basis.y, basis.z, dx, dy, dz, 0.001, -1, -1);
        shadeHit(basis.x, basis.y, basis.z, dx, dy, dz, hit1, snap1Color, i4);
        const z1 = hit1 ? hit1.t * invLen : INF_DEPTH;
        snap1Depth[idx] = z1;

        // Layer 2 (Ready-State hidden layer behind foreground objects!)
        if (state.ldiEnabled && hit1 && (hit1.kind === "box" || hit1.kind === "sphere")) {
          const skipB = hit1.kind === "box" ? hit1.idx : -1;
          const skipS = hit1.kind === "sphere" ? hit1.idx : -1;
          const hit2 = findClosestHit(basis.x, basis.y, basis.z, dx, dy, dz, hit1.t + 0.02, skipB, skipS);
          shadeHit(basis.x, basis.y, basis.z, dx, dy, dz, hit2, snap2Color, i4);
          snap2Depth[idx] = hit2 ? hit2.t * invLen : INF_DEPTH;
          snap2Valid[idx] = 1;
        }

        // Mini depth inset visualization
        const dVis = z1 >= INF_DEPTH ? 12 : Math.max(20, Math.min(255, Math.round(255 * (1.2 / (z1 + 0.5)))));
        depthData[i4] = dVis;
        depthData[i4 + 1] = Math.min(255, dVis + 12);
        depthData[i4 + 2] = Math.min(255, dVis + 24);
        depthData[i4 + 3] = 255;
      }
    }

    state.lastFullMs = performance.now() - t0;
    snapCam = basis;
    snapCount++;
    state.framesSinceSnap = 0;
    snapCountLabel.textContent = `Snap #${snapCount}`;
    depthInsetTitle.textContent = state.ldiEnabled ? "DEPTH L1+L2" : "DEPTH L1";
    depthCtx.putImageData(depthImage, 0, 0);

    // Visual shutter flash on both screens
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
  // 2.5D Depth Reprojection (Warps Layer 1, and optionally Layer 2 Ready-State)
  // =========================================================================
  function splatLayer(curBasis, srcColor, srcDepth, srcMask, dstColor, dstDepth, dstValid, validTag) {
    const sc = snapCam;
    const invFovX = 1 / (ASPECT * TAN_HALF_FOV);
    const invFovY = 1 / TAN_HALF_FOV;
    const halfW = W * 0.5;
    const halfH = H * 0.5;

    for (let py = 0; py < H; py++) {
      const sy = ndcYTable[py];
      const rowOff = py * W;
      for (let px = 0; px < W; px++) {
        const idx = rowOff + px;
        if (srcMask && srcMask[idx] === 0) continue;

        const z = srcDepth[idx];
        const sx = ndcXTable[px];
        const isSky = z >= INF_DEPTH;

        let rx, ry, rz;
        if (isSky) {
          rx = sc.fx + sc.rx * sx + sc.ux * sy;
          ry = sc.fy + sc.ry * sx + sc.uy * sy;
          rz = sc.fz + sc.rz * sx + sc.uz * sy;
        } else {
          const wx = sc.x + (sc.fx + sc.rx * sx + sc.ux * sy) * z;
          const wy = sc.y + (sc.fy + sc.ry * sx + sc.uy * sy) * z;
          const wz = sc.z + (sc.fz + sc.rz * sx + sc.uz * sy) * z;
          rx = wx - curBasis.x;
          ry = wy - curBasis.y;
          rz = wz - curBasis.z;
        }

        const cz = rx * curBasis.fx + ry * curBasis.fy + rz * curBasis.fz;
        if (cz <= 0.08) continue;

        const cx = (rx * curBasis.rx + ry * curBasis.ry + rz * curBasis.rz) / cz;
        const cy = (rx * curBasis.ux + ry * curBasis.uy + rz * curBasis.uz) / cz;

        const nxF = (cx * invFovX + 1) * halfW - 0.5;
        const nyF = (1 - cy * invFovY) * halfH - 0.5;
        const nx = Math.round(nxF);
        const ny = Math.round(nyF);
        if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;

        const outZ = isSky ? INF_DEPTH : cz;
        const src4 = idx * 4;
        const sr = srcColor[src4];
        const sg = srcColor[src4 + 1];
        const sb = srcColor[src4 + 2];

        let continuous = isSky;
        if (!isSky && px + 1 < W && py + 1 < H) {
          const zr = srcDepth[idx + 1];
          const zb = srcDepth[idx + W];
          const thr = z * state.flashSensitivity;
          if ((!srcMask || (srcMask[idx + 1] && srcMask[idx + W])) && Math.abs(zr - z) < thr && Math.abs(zb - z) < thr) {
            continuous = true;
          }
        }

        const dstIdx = ny * W + nx;
        if (outZ < dstDepth[dstIdx]) {
          dstDepth[dstIdx] = outZ;
          dstValid[dstIdx] = validTag;
          const d4 = dstIdx * 4;
          dstColor[d4] = sr;
          dstColor[d4 + 1] = sg;
          dstColor[d4 + 2] = sb;
          dstColor[d4 + 3] = 255;
        }

        if (continuous) {
          const sx2 = nxF > nx ? nx + 1 : nx - 1;
          const sy2 = nyF > ny ? ny + 1 : ny - 1;
          if (sx2 >= 0 && sx2 < W) {
            const i2 = ny * W + sx2;
            if (outZ < dstDepth[i2]) {
              dstDepth[i2] = outZ;
              dstValid[i2] = validTag;
              const d4 = i2 * 4;
              dstColor[d4] = sr; dstColor[d4 + 1] = sg; dstColor[d4 + 2] = sb; dstColor[d4 + 3] = 255;
            }
          }
          if (sy2 >= 0 && sy2 < H) {
            const i3 = sy2 * W + nx;
            if (outZ < dstDepth[i3]) {
              dstDepth[i3] = outZ;
              dstValid[i3] = validTag;
              const d4 = i3 * 4;
              dstColor[d4] = sr; dstColor[d4 + 1] = sg; dstColor[d4 + 2] = sb; dstColor[d4 + 3] = 255;
            }
          }
        }
      }
    }
  }

  // =========================================================================
  // Live Dynamic Layer (Hovering Drone rendered on top with Z-test)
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

    const invFovX = 1 / (ASPECT * TAN_HALF_FOV);
    const invFovY = 1 / TAN_HALF_FOV;
    const cx = (rx * basis.rx + ry * basis.ry + rz * basis.rz) / cz;
    const cy = (rx * basis.ux + ry * basis.uy + rz * basis.uz) / cz;

    const centerX = (cx * invFovX + 1) * (W * 0.5);
    const centerY = (1 - cy * invFovY) * (H * 0.5);
    const radiusPx = Math.ceil((drone.r / cz) * invFovY * (H * 0.5)) + 3;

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
        const h = intersectSphere(basis.x, basis.y, basis.z, rdx * invLen, rdy * invLen, rdz * invLen, drone, 0.001, 50);
        if (!h) continue;
        const z = h.t * invLen;
        const idx = y * W + x;
        if (z < depthBuf[idx]) {
          depthBuf[idx] = z;
          const ndl = Math.max(0.25, h.nx * SUN_DIR.x + h.ny * SUN_DIR.y + h.nz * SUN_DIR.z);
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
          if (sx < 0) sx = 0;
          else if (sx >= W) sx = W - 1;
          const i4 = (row + sx) * 4;
          sr += src[i4];
          sg += src[i4 + 1];
          sb += src[i4 + 2];
        }
        const o4 = (row + x) * 4;
        dst[o4] = sr * inv;
        dst[o4 + 1] = sg * inv;
        dst[o4 + 2] = sb * inv;
        dst[o4 + 3] = 255;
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
    const basis = buildCameraBasis(cam);

    let dYaw = cam.yaw - prevYaw;
    while (dYaw > Math.PI) dYaw -= Math.PI * 2;
    while (dYaw < -Math.PI) dYaw += Math.PI * 2;
    prevYaw = cam.yaw;
    angularSpeed = angularSpeed * 0.65 + (Math.abs(dYaw) / Math.max(0.008, dt)) * 0.35;

    const isFastSpin = state.bowstring && angularSpeed > 2.2;

    if (!snapCam) {
      takeSnapshot(basis);
    }

    // --- 1. Warp Layer 1 (Shared base for Left Warp-Only & Right Model) ---
    const tWarpStart = performance.now();
    l1Depth.fill(INF_DEPTH + 1);
    l1Valid.fill(0);
    splatLayer(basis, snap1Color, snap1Depth, null, l1Color, l1Depth, l1Valid, 1);
    const warpL1Ms = performance.now() - tWarpStart;

    // --- 2. Render LEFT Screen (Reference: Warp-Only OR Full Live Render) ---
    const tLeftStart = performance.now();
    let leftHolePixels = 0;
    if (state.leftMode === "full") {
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const idx = y * W + x;
          leftDepthBuf[idx] = traceStaticPixel(basis, x, y, leftData, idx * 4);
        }
      }
      leftHolePixels = 0;
    } else {
      leftDepthBuf.set(l1Depth);
      for (let i = 0; i < TOTAL_PIXELS; i++) {
        const i4 = i * 4;
        if (l1Valid[i] === 0) {
          leftData[i4] = 244;
          leftData[i4 + 1] = 63;
          leftData[i4 + 2] = 142;
          leftData[i4 + 3] = 255;
          leftHolePixels++;
        } else {
          leftData[i4] = l1Color[i4];
          leftData[i4 + 1] = l1Color[i4 + 1];
          leftData[i4 + 2] = l1Color[i4 + 2];
          leftData[i4 + 3] = 255;
        }
      }
    }
    if (state.dynamicObj) {
      renderDynamicDrone(basis, timeSec, leftData, leftDepthBuf);
    }
    const leftMs = (state.leftMode === "warp-only" ? warpL1Ms : 0) + (performance.now() - tLeftStart);

    // --- 3. Render RIGHT Screen (Active Model: Snapshot + L2 Ready-State + Supplement) ---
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
          if (y < H * 0.5) {
            blurTemp[i4] = 88; blurTemp[i4 + 1] = 128; blurTemp[i4 + 2] = 178; blurTemp[i4 + 3] = 255;
          } else {
            blurTemp[i4] = 56; blurTemp[i4 + 1] = 84; blurTemp[i4 + 2] = 60; blurTemp[i4 + 3] = 255;
          }
        } else {
          blurTemp[i4] = l1Color[i4];
          blurTemp[i4 + 1] = l1Color[i4 + 1];
          blurTemp[i4 + 2] = l1Color[i4 + 2];
          blurTemp[i4 + 3] = 255;
          l1Reused++;
        }
      }
      applySpinBlur(blurTemp, rightData, Math.min(8, angularSpeed * 1.6));
      rDepth.set(l1Depth);
    } else {
      if (state.bowstringTense) {
        state.bowstringTense = false;
        takeSnapshot(basis);
        l1Depth.fill(INF_DEPTH + 1);
        l1Valid.fill(0);
        splatLayer(basis, snap1Color, snap1Depth, null, l1Color, l1Depth, l1Valid, 1);
      }

      // Copy Layer 1 warp into Right working buffers
      rColor.set(l1Color);
      rDepth.set(l1Depth);
      rValid.set(l1Valid);

      // Layer 2 Ready-State LDI Splatting (0 Raycasts!)
      if (state.ldiEnabled) {
        splatLayer(basis, snap2Color, snap2Depth, snap2Valid, rColor, rDepth, rValid, 2);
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
            dirtyTileCount++;
          }
        }
      }

      const holeRatio = holePixels / TOTAL_PIXELS;
      state.framesSinceSnap++;
      state.frameParity ^= 1;
      const cacheExpired = state.cacheMaxFrames < 120 && state.framesSinceSnap >= state.cacheMaxFrames;

      // In Spider Mode, we NEVER do a Stop-The-World full snapshot!
      if (!state.spiderMode && ((state.autoSnap && holeRatio >= state.snapThreshold) || cacheExpired)) {
        takeSnapshot(basis);
        rightData.set(snap1Color);
        rDepth.set(snap1Depth);
        l1Reused = 0;
        l2Surfaced = 0;
        suppPixels = TOTAL_PIXELS;
        dirtyTileCount = TOTAL_TILES;
      } else {
        // Composite Layer 1 + Layer 2 Ready-State into rightData (and un-tinted cleanStaticColor)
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
            if (state.highlightSupp) {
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

        // Helper to trace & write both cleanStaticColor and (optionally highlighted) rightData
        const writeSupplementPixel = (px, py, idx) => {
          const i4 = idx * 4;
          rDepth[idx] = traceStaticPixel(basis, px, py, cleanStaticColor, i4);
          const cr = cleanStaticColor[i4], cg = cleanStaticColor[i4 + 1], cb = cleanStaticColor[i4 + 2];
          if (state.highlightSupp) {
            rightData[i4] = (cr * 0.45 + 30) | 0;
            rightData[i4 + 1] = Math.min(255, (cg * 0.45 + 145) | 0);
            rightData[i4 + 2] = (cb * 0.45 + 95) | 0;
          } else {
            rightData[i4] = cr; rightData[i4 + 1] = cg; rightData[i4 + 2] = cb;
          }
          rightData[i4 + 3] = 255;
        };

        // Supplement remaining missing pixels using selected algorithm
        if (state.algo === "tiled" || state.algo === "foveated") {
          const dirtyList = [];
          const cxTile = (TILES_X - 1) * 0.5;
          const cyTile = (TILES_Y - 1) * 0.5;
          for (let ty = 0; ty < TILES_Y; ty++) {
            for (let tx = 0; tx < TILES_X; tx++) {
              if (dirtyTiles[ty * TILES_X + tx] === 1) {
                const dist2 = (tx - cxTile) * (tx - cxTile) + (ty - cyTile) * (ty - cyTile);
                dirtyList.push({ tx, ty, dist2 });
              }
            }
          }
          if (state.algo === "foveated") {
            dirtyList.sort((a, b) => a.dist2 - b.dist2);
          }
          const maxTiles = Math.ceil(dirtyList.length * state.suppRate);
          for (let k = 0; k < maxTiles; k++) {
            const { tx, ty } = dirtyList[k];
            const x0 = tx * TILE_SIZE;
            const y0 = ty * TILE_SIZE;
            for (let dy = 0; dy < TILE_SIZE; dy++) {
              const py = y0 + dy;
              const row = py * W;
              for (let dx = 0; dx < TILE_SIZE; dx++) {
                const px = x0 + dx;
                const idx = row + px;
                if (rValid[idx] === 0) {
                  writeSupplementPixel(px, py, idx);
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
                const i4 = idx * 4;
                if (((px + py) & 1) === state.frameParity) {
                  writeSupplementPixel(px, py, idx);
                  suppPixels++;
                } else if (px > 0) {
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
                writeSupplementPixel(px, py, idx);
                suppPixels++;
              }
            }
          }
        }

        // SPIDER MODE: Rolling 1/16th tile refresh + Promote clean static frame back into cache!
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
                rDepth[idx] = traceStaticPixel(basis, px, py, cleanStaticColor, i4);
                rightData[i4] = cleanStaticColor[i4];
                rightData[i4 + 1] = cleanStaticColor[i4 + 1];
                rightData[i4 + 2] = cleanStaticColor[i4 + 2];
                rightData[i4 + 3] = 255;
              }
            }
          }
          state.spiderCursor = (state.spiderCursor + rollingBatch) % TOTAL_TILES;

          // Front legs grab new ground: promote clean static frame + depth into the rolling cache!
          snap1Color.set(cleanStaticColor);
          snap1Depth.set(rDepth);
          snapCam = basis;
        }
      }
    }

    if (state.dynamicObj) {
      renderDynamicDrone(basis, timeSec, rightData, rDepth);
    }

    const rightMs = warpL1Ms + (performance.now() - tRightStart);
    state.smoothedLeftMs = state.smoothedLeftMs === 0 ? leftMs : state.smoothedLeftMs * 0.82 + leftMs * 0.18;
    state.smoothedRightMs = state.smoothedRightMs === 0 ? rightMs : state.smoothedRightMs * 0.82 + rightMs * 0.18;

    // Record raw unsmoothed rightMs into the Stutter Monitor graph so spikes are clearly visible!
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
        // Hold steady so bowstring releases and snaps sharp 3D depth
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

  function drawFrameGraph() {
    const gw = graphCanvas.width;
    const gh = graphCanvas.height;
    graphCtx.fillStyle = "#080c14";
    graphCtx.fillRect(0, 0, gw, gh);

    // Dynamic scale (at least 60ms ceiling so spikes stand out clearly)
    let peak = 0;
    let sum = 0;
    for (let i = 0; i < graphCount; i++) {
      const v = frameHistory[i];
      if (v > peak) peak = v;
      sum += v;
    }
    const maxScale = Math.max(60, peak * 1.15);

    // 16.6ms (60 FPS) dashed reference line
    const y60 = gh - (16.6 / maxScale) * (gh - 8) - 4;
    graphCtx.strokeStyle = "rgba(56, 189, 248, 0.28)";
    graphCtx.setLineDash([4, 4]);
    graphCtx.beginPath();
    graphCtx.moveTo(0, y60);
    graphCtx.lineTo(gw, y60);
    graphCtx.stroke();
    graphCtx.setLineDash([]);

    // Draw frame-time bars oldest -> newest
    const barW = gw / GRAPH_LEN;
    for (let i = 0; i < graphCount; i++) {
      const idx = (graphHead - graphCount + i + GRAPH_LEN) % GRAPH_LEN;
      const ms = frameHistory[idx];
      const h = Math.max(2, (ms / maxScale) * (gh - 8));
      if (ms > 45) {
        graphCtx.fillStyle = "#f43f8e"; // Red/magenta stutter spike!
      } else if (ms > 22) {
        graphCtx.fillStyle = "#fbbf24"; // Amber moderate frame
      } else {
        graphCtx.fillStyle = state.spiderMode ? "#34d399" : "#38bdf8"; // Smooth frame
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

    metricRam.textContent = state.ldiEnabled ? "1.33 MB" : "0.66 MB";
    metricRamSub.textContent = state.ldiEnabled ? "2-Layer LDI (2× RAM)" : "1-Layer Color + Depth";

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
      takeSnapshot(buildCameraBasis(cam));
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

  btnSnap.addEventListener("click", () => takeSnapshot(buildCameraBasis(cam)));

  btnReset.addEventListener("click", () => {
    Object.assign(cam, DEFAULT_CAM);
    prevYaw = cam.yaw;
    state.peekDemo = false;
    state.flickDemo = false;
    btnPeekDemo.classList.remove("active-demo");
    btnFlickDemo.classList.remove("active-demo");
    takeSnapshot(buildCameraBasis(cam));
  });

  btnPeekDemo.addEventListener("click", () => {
    state.peekDemo = !state.peekDemo;
    state.flickDemo = false;
    btnFlickDemo.classList.remove("active-demo");
    btnPeekDemo.classList.toggle("active-demo", state.peekDemo);
    if (state.peekDemo) {
      Object.assign(cam, DEFAULT_CAM);
      takeSnapshot(buildCameraBasis(cam));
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
      takeSnapshot(buildCameraBasis(cam));
    }
  });

  chkLdi.addEventListener("change", () => {
    state.ldiEnabled = chkLdi.checked;
    takeSnapshot(buildCameraBasis(cam));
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
