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
  const mainCanvas = document.getElementById("mainCanvas");
  const mainCtx = mainCanvas.getContext("2d", { alpha: false });
  mainCanvas.width = W;
  mainCanvas.height = H;

  const depthCanvas = document.getElementById("depthCanvas");
  const depthCtx = depthCanvas.getContext("2d", { alpha: false });
  depthCanvas.width = W;
  depthCanvas.height = H;

  const canvasWrapper = document.getElementById("canvasWrapper");
  const shutterFlash = document.getElementById("shutterFlash");
  const shutterBadge = document.getElementById("shutterBadge");
  const spinBadge = document.getElementById("spinBadge");

  const hudMode = document.getElementById("hudMode");
  const hudReused = document.getElementById("hudReused");
  const hudSupp = document.getElementById("hudSupp");
  const hudMs = document.getElementById("hudMs");
  const snapCountLabel = document.getElementById("snapCountLabel");

  const metricReused = document.getElementById("metricReused");
  const barReused = document.getElementById("barReused");
  const metricSupp = document.getElementById("metricSupp");
  const barSupp = document.getElementById("barSupp");
  const metricTiles = document.getElementById("metricTiles");
  const metricTilesPct = document.getElementById("metricTilesPct");
  const metricMs = document.getElementById("metricMs");
  const metricSavings = document.getElementById("metricSavings");

  const modeButtons = document.querySelectorAll("#modeButtons button");
  const btnSnap = document.getElementById("btnSnap");
  const btnReset = document.getElementById("btnReset");
  const btnPeekDemo = document.getElementById("btnPeekDemo");
  const btnFlickDemo = document.getElementById("btnFlickDemo");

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
  // Framebuffers & Snapshot Storage
  // =========================================================================
  const outImage = mainCtx.createImageData(W, H);
  const outData = outImage.data;

  const depthImage = depthCtx.createImageData(W, H);
  const depthData = depthImage.data;

  // Snapshot (frozen static world + linear view-Z depth)
  const snapColor = new Uint8ClampedArray(TOTAL_PIXELS * 4);
  const snapDepth = new Float32Array(TOTAL_PIXELS);
  let snapCam = null;
  let snapCount = 0;

  // Working buffers for each frame
  const curColor = new Uint8ClampedArray(TOTAL_PIXELS * 4);
  const curDepth = new Float32Array(TOTAL_PIXELS);
  const curValid = new Uint8Array(TOTAL_PIXELS); // 0 = hole, 1 = warped, 2 = supplemented
  const dirtyTiles = new Uint8Array(TOTAL_TILES);
  const blurTemp = new Uint8ClampedArray(TOTAL_PIXELS * 4);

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
    mode: "supplement", // "supplement" | "warp-only" | "full"
    algo: "tiled", // "tiled" | "foveated" | "checkerboard" | "exact"
    highlightSupp: true,
    bowstring: true,
    dynamicObj: true,
    autoSnap: true,
    snapThreshold: 0.22,
    suppRate: 1.0,         // 0.15 .. 1.0 per-frame supplement budget
    cacheMaxFrames: 120,   // 120 = hold until threshold; <120 = max frames cached
    flashSensitivity: 0.06, // depth-jump discontinuity tolerance
    framesSinceSnap: 0,
    frameParity: 0,
    peekDemo: false,
    flickDemo: false,
    flickTimer: 0,
    lastFullMs: 3.5,
    smoothedMs: 0,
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
    // The iconic Half-Wall right in front of the viewer
    {
      minX: -1.65, maxX: 1.65,
      minY: 0.0,   maxY: 1.32,
      minZ: 0.85,  maxZ: 1.35,
      mat: "wall",
    },
    // Half-wall stone cap
    {
      minX: -1.72, maxX: 1.72,
      minY: 1.32,  maxY: 1.44,
      minZ: 0.78,  maxZ: 1.42,
      mat: "cap",
    },
    // Tree trunk (hidden behind the half-wall from start!)
    {
      minX: -0.26, maxX: 0.26,
      minY: 0.0,   maxY: 2.35,
      minZ: -1.65, maxZ: -1.13,
      mat: "trunk",
    },
    // Left crate (adds foreground/midground parallax)
    {
      minX: -3.2, maxX: -2.2,
      minY: 0.0,  maxY: 1.0,
      minZ: -0.8, maxZ: 0.2,
      mat: "crate",
    },
    // Right concrete pillar
    {
      minX: 2.4,  maxX: 3.1,
      minY: 0.0,  maxY: 3.2,
      minZ: -1.9, maxZ: -1.2,
      mat: "pillar",
    },
    // Distant second tree trunk
    {
      minX: -4.1, maxX: -3.7,
      minY: 0.0,  maxY: 2.2,
      minZ: -5.8, maxZ: -5.4,
      mat: "trunk",
    },
  ];

  const spheres = [
    // Main tree foliage clusters jutting out above the half-wall
    { x: 0.0,  y: 2.75, z: -1.39, r: 1.08, mat: "leaf1" },
    { x: -0.78, y: 2.35, z: -1.25, r: 0.78, mat: "leaf2" },
    { x: 0.82,  y: 2.42, z: -1.48, r: 0.82, mat: "leaf2" },
    { x: 0.08,  y: 3.45, z: -1.35, r: 0.72, mat: "leaf3" },
    // Distant second tree foliage
    { x: -3.9, y: 2.8, z: -5.6, r: 1.15, mat: "leaf2" },
  ];

  // Dynamic moving drone (rendered in live layer)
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

    // up = cross(right, forward)
    const ux = ry * fz - rz * fy;
    const uy = rz * fx - rx * fz;
    const uz = rx * fy - ry * fx;

    return {
      x: c.x, y: c.y, z: c.z,
      yaw: c.yaw, pitch: c.pitch,
      fx, fy, fz,
      rx, ry, rz,
      ux, uy, uz,
    };
  }

  // =========================================================================
  // Analytic Ray Intersection & Shading (Static World)
  // =========================================================================
  function intersectBox(ox, oy, oz, dx, dy, dz, b, maxT) {
    let tmin = 0.001;
    let tmax = maxT;
    let nx = 0, ny = 0, nz = 0;

    // X slab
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

    // Y slab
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

    // Z slab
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

    return { t: tmin, nx, ny, nz, mat: b.mat };
  }

  function intersectSphere(ox, oy, oz, dx, dy, dz, s, maxT) {
    const lx = ox - s.x;
    const ly = oy - s.y;
    const lz = oz - s.z;
    const b = lx * dx + ly * dy + lz * dz;
    const c = lx * lx + ly * ly + lz * lz - s.r * s.r;
    const disc = b * b - c;
    if (disc < 0) return null;
    const t = -b - Math.sqrt(disc);
    if (t <= 0.001 || t >= maxT) return null;
    const hx = ox + dx * t;
    const hy = oy + dy * t;
    const hz = oz + dz * t;
    const invR = 1 / s.r;
    return { t, nx: (hx - s.x) * invR, ny: (hy - s.y) * invR, nz: (hz - s.z) * invR, mat: s.mat };
  }

  function isInShadow(px, py, pz) {
    const ox = px + SUN_DIR.x * 0.02;
    const oy = py + SUN_DIR.y * 0.02;
    const oz = pz + SUN_DIR.z * 0.02;
    for (let i = 0; i < boxes.length; i++) {
      if (intersectBox(ox, oy, oz, SUN_DIR.x, SUN_DIR.y, SUN_DIR.z, boxes[i], 20)) return true;
    }
    for (let i = 0; i < spheres.length; i++) {
      if (intersectSphere(ox, oy, oz, SUN_DIR.x, SUN_DIR.y, SUN_DIR.z, spheres[i], 20)) return true;
    }
    return false;
  }

  // Writes RGBA into dst[idx4..] and returns linear view-Z depth
  function traceStaticPixel(basis, px, py, dstColor, idx4) {
    const sx = ndcXTable[px];
    const sy = ndcYTable[py];

    // Unnormalized ray direction in world space (view-Z along forward = 1.0)
    let rdx = basis.fx + basis.rx * sx + basis.ux * sy;
    let rdy = basis.fy + basis.ry * sx + basis.uy * sy;
    let rdz = basis.fz + basis.rz * sx + basis.uz * sy;
    const rayLen = Math.hypot(rdx, rdy, rdz);
    const invLen = 1 / rayLen;
    const dx = rdx * invLen;
    const dy = rdy * invLen;
    const dz = rdz * invLen;

    let bestT = 65.0;
    let hit = null;

    // Ground plane (y = 0)
    if (dy < -1e-5) {
      const tg = -basis.y / dy;
      if (tg > 0.001 && tg < bestT) {
        bestT = tg;
        hit = { t: tg, nx: 0, ny: 1, nz: 0, mat: "ground" };
      }
    }

    // Boxes
    for (let i = 0; i < boxes.length; i++) {
      const h = intersectBox(basis.x, basis.y, basis.z, dx, dy, dz, boxes[i], bestT);
      if (h) {
        bestT = h.t;
        hit = h;
      }
    }

    // Spheres
    for (let i = 0; i < spheres.length; i++) {
      const h = intersectSphere(basis.x, basis.y, basis.z, dx, dy, dz, spheres[i], bestT);
      if (h) {
        bestT = h.t;
        hit = h;
      }
    }

    if (!hit) {
      // Sky gradient + sun glow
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
      return INF_DEPTH;
    }

    const hx = basis.x + dx * hit.t;
    const hy = basis.y + dy * hit.t;
    const hz = basis.z + dz * hit.t;

    // Base procedural albedo
    let ar = 180, ag = 180, ab = 180;
    if (hit.mat === "ground") {
      const gx = Math.floor(hx * 1.2);
      const gz = Math.floor(hz * 1.2);
      const checker = (gx + gz) & 1;
      ar = checker ? 62 : 52;
      ag = checker ? 94 : 80;
      ab = checker ? 64 : 55;
    } else if (hit.mat === "wall") {
      // Subtle brick pattern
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

    // Lighting + hard shadow
    const ndl = Math.max(0, hit.nx * SUN_DIR.x + hit.ny * SUN_DIR.y + hit.nz * SUN_DIR.z);
    const shadow = ndl > 0.01 && isInShadow(hx, hy, hz) ? 0.35 : 1.0;
    const ambient = 0.34;
    const diff = ndl * 0.78 * shadow;

    // Subtle distance fog
    const fog = Math.min(0.65, (hit.t * hit.t) / 1400);
    const r = (ar * (ambient + diff)) * (1 - fog) + 120 * fog;
    const g = (ag * (ambient + diff)) * (1 - fog) + 158 * fog;
    const b = (ab * (ambient + diff)) * (1 - fog) + 205 * fog;

    dstColor[idx4] = r > 255 ? 255 : r;
    dstColor[idx4 + 1] = g > 255 ? 255 : g;
    dstColor[idx4 + 2] = b > 255 ? 255 : b;
    dstColor[idx4 + 3] = 255;

    // Linear view-Z depth = hit.t / rayLen
    return hit.t * invLen;
  }

  // =========================================================================
  // Take a Full Snapshot (Shutter Snap)
  // =========================================================================
  function takeSnapshot(basis) {
    const t0 = performance.now();
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const idx = y * W + x;
        const z = traceStaticPixel(basis, x, y, snapColor, idx * 4);
        snapDepth[idx] = z;

        // Render mini depth inset
        const dVis = z >= INF_DEPTH ? 12 : Math.max(20, Math.min(255, Math.round(255 * (1.2 / (z + 0.5)))));
        const d4 = idx * 4;
        depthData[d4] = dVis;
        depthData[d4 + 1] = Math.min(255, dVis + 12);
        depthData[d4 + 2] = Math.min(255, dVis + 24);
        depthData[d4 + 3] = 255;
      }
    }
    state.lastFullMs = performance.now() - t0;
    snapCam = basis;
    snapCount++;
    state.framesSinceSnap = 0;
    snapCountLabel.textContent = `Snap #${snapCount}`;
    depthCtx.putImageData(depthImage, 0, 0);

    // Visual shutter flash
    shutterFlash.classList.add("flash");
    state.shutterFlashTimer = 0.22;
    shutterBadge.textContent = `SHUTTER: SNAP #${snapCount}`;
    shutterBadge.className = "pill pill-active-cyan";
    requestAnimationFrame(() => shutterFlash.classList.remove("flash"));
  }

  // =========================================================================
  // 2.5D Depth Reprojection (Warp Snapshot into Current Viewpoint)
  // =========================================================================
  function warpSnapshot(curBasis) {
    curDepth.fill(INF_DEPTH + 1);
    curValid.fill(0);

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
        const z = snapDepth[idx];
        const sx = ndcXTable[px];

        let rx, ry, rz;
        let isSky = z >= INF_DEPTH;

        if (isSky) {
          // Project sky direction at infinity
          rx = sc.fx + sc.rx * sx + sc.ux * sy;
          ry = sc.fy + sc.ry * sx + sc.uy * sy;
          rz = sc.fz + sc.rz * sx + sc.uz * sy;
        } else {
          // Reconstruct 3D world position from snapped pixel + linear depth
          const wx = sc.x + (sc.fx + sc.rx * sx + sc.ux * sy) * z;
          const wy = sc.y + (sc.fy + sc.ry * sx + sc.uy * sy) * z;
          const wz = sc.z + (sc.fz + sc.rz * sx + sc.uz * sy) * z;
          rx = wx - curBasis.x;
          ry = wy - curBasis.y;
          rz = wz - curBasis.z;
        }

        // Transform into current camera space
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
        const sr = snapColor[src4];
        const sg = snapColor[src4 + 1];
        const sb = snapColor[src4 + 2];

        // Check if continuous with neighbors using Flashlight Edge Sensitivity
        let continuous = false;
        if (!isSky && px + 1 < W && py + 1 < H) {
          const zr = snapDepth[idx + 1];
          const zb = snapDepth[idx + W];
          const thr = z * state.flashSensitivity;
          if (Math.abs(zr - z) < thr && Math.abs(zb - z) < thr) {
            continuous = true;
          }
        } else if (isSky) {
          continuous = true;
        }

        // Splat primary pixel
        const dstIdx = ny * W + nx;
        if (outZ < curDepth[dstIdx]) {
          curDepth[dstIdx] = outZ;
          curValid[dstIdx] = 1;
          const d4 = dstIdx * 4;
          curColor[d4] = sr;
          curColor[d4 + 1] = sg;
          curColor[d4 + 2] = sb;
          curColor[d4 + 3] = 255;
        }

        // Fill tiny 2x2 sub-pixel cracks ONLY on continuous surfaces (never across depth jumps!)
        if (continuous) {
          const sx2 = nxF > nx ? nx + 1 : nx - 1;
          const sy2 = nyF > ny ? ny + 1 : ny - 1;
          if (sx2 >= 0 && sx2 < W) {
            const i2 = ny * W + sx2;
            if (outZ < curDepth[i2]) {
              curDepth[i2] = outZ;
              curValid[i2] = 1;
              const d4 = i2 * 4;
              curColor[d4] = sr; curColor[d4 + 1] = sg; curColor[d4 + 2] = sb; curColor[d4 + 3] = 255;
            }
          }
          if (sy2 >= 0 && sy2 < H) {
            const i3 = sy2 * W + nx;
            if (outZ < curDepth[i3]) {
              curDepth[i3] = outZ;
              curValid[i3] = 1;
              const d4 = i3 * 4;
              curColor[d4] = sr; curColor[d4 + 1] = sg; curColor[d4 + 2] = sb; curColor[d4 + 3] = 255;
            }
          }
        }
      }
    }
  }

  // =========================================================================
  // Live Dynamic Layer (Hovering Drone rendered on top with Z-test)
  // =========================================================================
  function renderDynamicDrone(basis, timeSec) {
    // Orbit around the tree & peek over the half-wall
    drone.x = Math.sin(timeSec * 1.15) * 1.55;
    drone.y = 1.95 + Math.sin(timeSec * 2.4) * 0.35;
    drone.z = -0.15 + Math.cos(timeSec * 1.15) * 1.1;

    // Project drone center to get screen bounding box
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
        let rdx = basis.fx + basis.rx * sx + basis.ux * sy;
        let rdy = basis.fy + basis.ry * sx + basis.uy * sy;
        let rdz = basis.fz + basis.rz * sx + basis.uz * sy;
        const rayLen = Math.hypot(rdx, rdy, rdz);
        const invLen = 1 / rayLen;
        const dx = rdx * invLen;
        const dy = rdy * invLen;
        const dz = rdz * invLen;

        const h = intersectSphere(basis.x, basis.y, basis.z, dx, dy, dz, drone, 50);
        if (!h) continue;
        const z = h.t * invLen;
        const idx = y * W + x;
        if (z < curDepth[idx]) {
          curDepth[idx] = z;
          const ndl = Math.max(0.25, h.nx * SUN_DIR.x + h.ny * SUN_DIR.y + h.nz * SUN_DIR.z);
          const d4 = idx * 4;
          outData[d4] = Math.min(255, 255 * ndl + 30);
          outData[d4 + 1] = Math.min(255, 190 * ndl + 20);
          outData[d4 + 2] = Math.min(255, 45 * ndl);
          outData[d4 + 3] = 255;
        }
      }
    }
  }

  // =========================================================================
  // Cheap Horizontal Motion Blur ("Tense Bowstring" during Fast 180° Spin)
  // =========================================================================
  function applySpinBlur(src, dst, radius) {
    const r = Math.min(9, Math.max(2, radius | 0));
    const count = r * 2 + 1;
    const inv = 1 / count;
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
  // Main Frame Render Loop
  // =========================================================================
  let lastTime = performance.now();

  function frame(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    const timeSec = now * 0.001;

    // 1. Update Camera from Keyboard or Auto Demos
    updateCamera(dt, timeSec);
    const basis = buildCameraBasis(cam);

    // Track angular spin velocity for "Tense Bowstring"
    let dYaw = cam.yaw - prevYaw;
    while (dYaw > Math.PI) dYaw -= Math.PI * 2;
    while (dYaw < -Math.PI) dYaw += Math.PI * 2;
    prevYaw = cam.yaw;
    angularSpeed = angularSpeed * 0.65 + (Math.abs(dYaw) / Math.max(0.008, dt)) * 0.35;

    const isFastSpin = state.bowstring && state.mode !== "full" && angularSpeed > 2.2;

    if (!snapCam) {
      takeSnapshot(basis);
    }

    const tStart = performance.now();
    let reusedPixels = 0;
    let suppPixels = 0;
    let dirtyTileCount = 0;

    if (state.mode === "full") {
      // Full Brute-Force Live Render (Baseline)
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const idx = y * W + x;
          curDepth[idx] = traceStaticPixel(basis, x, y, outData, idx * 4);
        }
      }
      reusedPixels = 0;
      suppPixels = TOTAL_PIXELS;
      dirtyTileCount = TOTAL_TILES;
    } else if (isFastSpin) {
      // "TENSE BOWSTRING" FAST-SPIN MODE:
      // Skip full 3D depth snapping mid-spin; warp + cheap motion blur until spin stops!
      state.bowstringTense = true;
      warpSnapshot(basis);

      // Fill any missing screen edges with cheap low-res sky/ground tint during the blur
      for (let i = 0; i < TOTAL_PIXELS; i++) {
        const i4 = i * 4;
        if (curValid[i] === 0) {
          const y = (i / W) | 0;
          if (y < H * 0.5) {
            blurTemp[i4] = 88; blurTemp[i4 + 1] = 128; blurTemp[i4 + 2] = 178; blurTemp[i4 + 3] = 255;
          } else {
            blurTemp[i4] = 56; blurTemp[i4 + 1] = 84; blurTemp[i4 + 2] = 60; blurTemp[i4 + 3] = 255;
          }
        } else {
          blurTemp[i4] = curColor[i4];
          blurTemp[i4 + 1] = curColor[i4 + 1];
          blurTemp[i4 + 2] = curColor[i4 + 2];
          blurTemp[i4 + 3] = 255;
          reusedPixels++;
        }
      }
      applySpinBlur(blurTemp, outData, Math.min(8, angularSpeed * 1.6));
      suppPixels = 0;
      dirtyTileCount = 0;
    } else {
      // If we just released the "tense bowstring" after a fast spin, snap fresh 3D depth immediately!
      if (state.bowstringTense) {
        state.bowstringTense = false;
        takeSnapshot(basis);
      }

      // Warp saved 2.5D snapshot into current camera
      warpSnapshot(basis);

      // Identify missing pixels & dirty 8x8 tiles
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
              if (curValid[row + dx] === 0) {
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

      // Auto-Snap Threshold or Caching Rate expiry check (only in supplement mode)
      if (state.mode === "supplement" && ((state.autoSnap && holeRatio >= state.snapThreshold) || cacheExpired)) {
        takeSnapshot(basis);
        // Copy crisp new snapshot directly
        outData.set(snapColor);
        curDepth.set(snapDepth);
        reusedPixels = 0;
        suppPixels = TOTAL_PIXELS;
        dirtyTileCount = TOTAL_TILES;
      } else if (state.mode === "warp-only") {
        // Expose raw disocclusion holes in glowing magenta
        for (let i = 0; i < TOTAL_PIXELS; i++) {
          const i4 = i * 4;
          if (curValid[i] === 0) {
            outData[i4] = 244;
            outData[i4 + 1] = 63;
            outData[i4 + 2] = 142;
            outData[i4 + 3] = 255;
          } else {
            outData[i4] = curColor[i4];
            outData[i4 + 1] = curColor[i4 + 1];
            outData[i4 + 2] = curColor[i4 + 2];
            outData[i4 + 3] = 255;
            reusedPixels++;
          }
        }
        suppPixels = holePixels;
      } else {
        // SNAPSHOT + SUPPLEMENT MODE
        // First copy all warped pixels into outData
        for (let i = 0; i < TOTAL_PIXELS; i++) {
          const i4 = i * 4;
          if (curValid[i] === 1) {
            outData[i4] = curColor[i4];
            outData[i4 + 1] = curColor[i4 + 1];
            outData[i4 + 2] = curColor[i4 + 2];
            outData[i4 + 3] = 255;
            reusedPixels++;
          } else {
            // Unfilled/queued disocclusion fallback (subtle dark magenta if throttled by budget)
            outData[i4] = 110;
            outData[i4 + 1] = 28;
            outData[i4 + 2] = 74;
            outData[i4 + 3] = 255;
          }
        }

        if (state.algo === "tiled" || state.algo === "foveated") {
          // Build list of dirty tiles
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
            // Center-First Priority Queue: closest tiles to gaze center get supplemented first!
            dirtyList.sort((a, b) => a.dist2 - b.dist2);
          }

          const maxTilesToProcess = Math.ceil(dirtyList.length * state.suppRate);
          for (let k = 0; k < maxTilesToProcess; k++) {
            const { tx, ty } = dirtyList[k];
            const x0 = tx * TILE_SIZE;
            const y0 = ty * TILE_SIZE;
            for (let dy = 0; dy < TILE_SIZE; dy++) {
              const py = y0 + dy;
              const row = py * W;
              for (let dx = 0; dx < TILE_SIZE; dx++) {
                const px = x0 + dx;
                const idx = row + px;
                if (curValid[idx] === 0) {
                  const i4 = idx * 4;
                  curDepth[idx] = traceStaticPixel(basis, px, py, outData, i4);
                  if (state.highlightSupp) {
                    outData[i4] = (outData[i4] * 0.45 + 30) | 0;
                    outData[i4 + 1] = Math.min(255, (outData[i4 + 1] * 0.45 + 145) | 0);
                    outData[i4 + 2] = (outData[i4 + 2] * 0.45 + 95) | 0;
                  }
                  suppPixels++;
                }
              }
            }
            if (state.highlightSupp) {
              for (let dx = 0; dx < TILE_SIZE; dx++) {
                const top4 = (y0 * W + x0 + dx) * 4;
                outData[top4 + 1] = Math.min(255, outData[top4 + 1] + 28);
              }
            }
          }
        } else if (state.algo === "checkerboard") {
          // Checkerboard 50% Interlaced: supplement half the missing pixels each frame
          const maxSupp = Math.ceil(holePixels * state.suppRate);
          for (let py = 0; py < H && suppPixels < maxSupp; py++) {
            const row = py * W;
            for (let px = 0; px < W && suppPixels < maxSupp; px++) {
              const idx = row + px;
              if (curValid[idx] === 0) {
                const i4 = idx * 4;
                if (((px + py) & 1) === state.frameParity) {
                  curDepth[idx] = traceStaticPixel(basis, px, py, outData, i4);
                  if (state.highlightSupp) {
                    outData[i4] = (outData[i4] * 0.45 + 30) | 0;
                    outData[i4 + 1] = Math.min(255, (outData[i4 + 1] * 0.45 + 145) | 0);
                    outData[i4 + 2] = (outData[i4 + 2] * 0.45 + 95) | 0;
                  }
                  suppPixels++;
                } else if (px > 0) {
                  // Cheap horizontal neighbor copy for skipped checkerboard pixels
                  const prev4 = i4 - 4;
                  outData[i4] = outData[prev4];
                  outData[i4 + 1] = outData[prev4 + 1];
                  outData[i4 + 2] = outData[prev4 + 2];
                }
              }
            }
          }
        } else {
          // Exact Per-Pixel supplementing (capped by Supplement Rate)
          const maxSupp = Math.ceil(holePixels * state.suppRate);
          for (let py = 0; py < H && suppPixels < maxSupp; py++) {
            const row = py * W;
            for (let px = 0; px < W && suppPixels < maxSupp; px++) {
              const idx = row + px;
              if (curValid[idx] === 0) {
                const i4 = idx * 4;
                curDepth[idx] = traceStaticPixel(basis, px, py, outData, i4);
                if (state.highlightSupp) {
                  outData[i4] = (outData[i4] * 0.45 + 30) | 0;
                  outData[i4 + 1] = Math.min(255, (outData[i4 + 1] * 0.45 + 145) | 0);
                  outData[i4 + 2] = (outData[i4 + 2] * 0.45 + 95) | 0;
                }
                suppPixels++;
              }
            }
          }
        }
      }
    }

    // Live Dynamic Layer (Moving Drone always crisp on top, even during fast spins!)
    if (state.dynamicObj) {
      renderDynamicDrone(basis, timeSec);
    }

    const frameMs = performance.now() - tStart;
    state.smoothedMs = state.smoothedMs === 0 ? frameMs : state.smoothedMs * 0.82 + frameMs * 0.18;

    mainCtx.putImageData(outImage, 0, 0);

    // Update UI & Telemetry
    updateHUD(reusedPixels, suppPixels, dirtyTileCount, isFastSpin, dt);

    requestAnimationFrame(frame);
  }

  // =========================================================================
  // Camera Movement & Demos
  // =========================================================================
  function updateCamera(dt, timeSec) {
    if (state.flickDemo) {
      state.flickTimer += dt;
      if (state.flickTimer < 0.35) {
        cam.yaw += dt * 9.2; // Fast 180-degree whip spin!
      } else if (state.flickTimer < 0.85) {
        // Hold steady so bowstring releases and snaps sharp 3D depth
      } else if (state.flickTimer < 1.2) {
        cam.yaw -= dt * 9.2; // Whip back to half-wall
      } else {
        cam.yaw = DEFAULT_CAM.yaw;
        state.flickDemo = false;
        btnFlickDemo.classList.remove("active-demo");
      }
      return;
    }

    if (state.peekDemo) {
      // Smoothly strafe left & right to peek around the half-wall!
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

    // Keep within reasonable arena bounds
    cam.x = Math.max(-5.5, Math.min(5.5, cam.x));
    cam.z = Math.max(-0.2, Math.min(7.5, cam.z));
  }

  // =========================================================================
  // Telemetry & Badges
  // =========================================================================
  let hudTick = 0;
  function updateHUD(reusedPixels, suppPixels, dirtyTileCount, isFastSpin, dt) {
    if (state.shutterFlashTimer > 0) {
      state.shutterFlashTimer -= dt;
      if (state.shutterFlashTimer <= 0) {
        shutterBadge.textContent = "SHUTTER: READY";
        shutterBadge.className = "pill pill-idle";
      }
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

    const reusedPct = (reusedPixels / TOTAL_PIXELS) * 100;
    const suppPct = (suppPixels / TOTAL_PIXELS) * 100;
    const tilesPct = (dirtyTileCount / TOTAL_TILES) * 100;

    const modeLabels = {
      supplement: "Snapshot + Supplement",
      "warp-only": "Warp Only (Holes)",
      full: "Full Live Render",
    };

    hudMode.textContent = isFastSpin ? "Bowstring Spin Blur" : modeLabels[state.mode];
    hudReused.textContent = `${reusedPct.toFixed(1)}%`;
    hudSupp.textContent = `${suppPct.toFixed(1)}%`;
    hudMs.textContent = `${state.smoothedMs.toFixed(2)} ms`;

    metricReused.textContent = `${reusedPct.toFixed(1)}%`;
    barReused.style.width = `${reusedPct.toFixed(1)}%`;

    metricSupp.textContent = `${suppPct.toFixed(1)}%`;
    barSupp.style.width = `${suppPct.toFixed(1)}%`;

    metricTiles.textContent = `${dirtyTileCount} / ${TOTAL_TILES}`;
    metricTilesPct.textContent = `${tilesPct.toFixed(1)}% of screen`;

    metricMs.textContent = `${state.smoothedMs.toFixed(2)} ms`;
    if (state.mode === "full") {
      metricSavings.textContent = "Baseline (100% raycast)";
    } else {
      const speedup = state.lastFullMs / Math.max(0.05, state.smoothedMs);
      metricSavings.textContent = `~${speedup.toFixed(1)}× vs full snap (${state.lastFullMs.toFixed(1)} ms)`;
    }
  }

  // =========================================================================
  // Event Listeners
  // =========================================================================
  canvasWrapper.addEventListener("pointerdown", (e) => {
    isDragging = true;
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
    canvasWrapper.setPointerCapture(e.pointerId);
    if (state.peekDemo) {
      state.peekDemo = false;
      btnPeekDemo.classList.remove("active-demo");
    }
  });

  canvasWrapper.addEventListener("pointermove", (e) => {
    if (!isDragging) return;
    const dx = e.clientX - lastMouseX;
    const dy = e.clientY - lastMouseY;
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
    cam.yaw += dx * 0.0065;
    cam.pitch = Math.max(-0.65, Math.min(0.65, cam.pitch - dy * 0.0045));
  });

  canvasWrapper.addEventListener("pointerup", () => { isDragging = false; });
  canvasWrapper.addEventListener("pointercancel", () => { isDragging = false; });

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

  modeButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      modeButtons.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.mode = btn.dataset.mode;
    });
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
