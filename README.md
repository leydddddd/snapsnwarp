# Snapshot & Warp Renderer

**[Try the Live Interactive Demo →](https://leydddddd.github.io/snapsnwarp/)**

An interactive, zero-dependency browser lab for exploring **temporal depth reprojection**, **disocclusion supplementing**, **tile-based rendering passes**, **foveated priority queues**, and **motion-adaptive fast-spin blur** ("tense bowstring" mode).

## Side-by-Side Preview (`Auto-Peek Half-Wall`)

![Side-by-side comparison of Warp Only vs Snapshot + Supplement during Auto-Peek Half-Wall](assets/demo-comparison.gif)

- **Left (`Warp Only`):** Reuses the saved 2.5D snapshot as the camera peeks around the half-wall—exposing raw **disocclusion holes** in magenta where the hidden tree trunk and background were occluded during the last snapshot.
- **Right (`Snapshot + Supplement`):** Reuses the same warped pixels and **only renders the newly revealed slivers** (highlighted in green using 8×8 tiles), saving 80–95%+ of per-frame raycasts.

## About

Most games brute-force render 100% of every frame from scratch, even when 90% of the screen barely changed. **Snapshot & Warp** makes modern temporal rendering techniques visible and touchable right in the browser:

1. **Dual Synced Live Viewports:** Compare **Warp Only (Raw Holes)** or **Full Live Render (100% Brute Force)** on the left directly against **Snapshot + Supplement** on the right in real time.
2. **Shutter Snap + 2-Layer Ready-State LDI:** Captures the front 2.5D surface (**Layer 1**) plus an optional hidden **Layer 2** behind foreground objects (like the tree trunk behind the half-wall) so peeking surfaces hidden geometry straight from memory with **0 raycasts** (demonstrating the **2× RAM vs. Compute** tradeoff live).
3. **Depth Reprojection (Warp):** Shifts saved pixels into the new camera viewpoint using depth math—reusing 80–95%+ of the frame without re-rendering.
4. **Disocclusion Supplementing:** Only renders newly revealed slivers that even Layer 2 couldn't see.
4. **Qualitative Supplement Algorithms:**
   - **Tiled 8×8 (GPU-Friendly):** Processes dirty 8×8 tiles in uniform batches.
   - **Center-First Priority Queue (Foveated):** Sorts dirty tiles by distance from the gaze center and fills the center first within a per-frame budget.
   - **Checkerboard 50% Interlaced:** Supplements alternating pixels on even/odd frames.
   - **Exact Per-Pixel:** Fills every missing pixel individually.
5. **Quantitative Dials:**
   - **Supplement Rate (Per-Frame Budget):** Caps how many dirty tiles/pixels are filled per frame.
   - **Caching Rate (Snapshot Persistence):** Sets a maximum frame lifetime before refreshing the cached snapshot.
   - **Flashlight Edge Sensitivity:** Tunes the depth-jump continuity threshold (strict seams vs. looser stretching with fewer rays).
   - **Auto-Snap Threshold:** Automatically snaps a fresh keyframe when missing/supplemented pixels exceed the chosen percentage.
6. **"Tense Bowstring" Fast-Spin Mode:** Skips full 3D depth snapping during rapid 180° flicks, showing a cheap motion-blurred warp and snapping sharp 3D depth the instant the spin slows down.
7. **Spider Mode (Rolling Cache Accumulation) + Stutter Monitor:** Eliminates "Stop-The-World" full-snapshot stutter spikes by promoting newly supplemented pixels directly back into the short-term cache and refreshing a rolling 1/16th slice of tiles each frame—visualized live on the **Frame-Time Pacing Graph**.
8. **Static vs. Live Dynamic Layer:** Renders a moving drone live on top of the frozen static snapshot with proper Z-buffer occlusion behind the half-wall.

## Controls

- **Drag Mouse:** Look around / flick spin
- **W / A / S / D** (or Arrow Keys): Move & strafe around the half-wall
- **Space:** Manually trigger a fresh shutter snap
- **Auto-Peek Half-Wall:** Automatically strafes side-to-side to reveal disocclusion slivers in real time
- **Test 180° Spin:** Triggers a rapid whip-spin to test the "tense bowstring" blur and snap release

## Running Locally

No build tools or dependencies required—just open `index.html` in any modern browser, or run:

```bash
python -m http.server 8080
```

## Live Hosting (GitHub Pages)

Go to **Settings → Pages** in this repository and set the source to the `main` branch (`/ (root)`).
