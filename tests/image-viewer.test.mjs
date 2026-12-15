import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  applyPinchGesture,
  clampPan,
  clampZoomScale,
  computeFittedImageSize,
  computeMaxPan,
  createGestureState,
  getPinchMetrics,
  handleGesturePointerDown,
  handleGesturePointerMove,
  handleGesturePointerUp,
  INITIAL_TRANSFORM,
  MAX_ZOOM_SCALE,
  MIN_ZOOM_SCALE,
  zoomAroundPoint,
} from "../src/lib/image-viewer.ts";

const ROOT = process.cwd();

test("computeFittedImageSize fits wide, tall, square, and small images within viewport without distortion", () => {
  const cases = [
    { name: "ultra-wide on mobile", img: { width: 1579, height: 158 }, vp: { width: 375, height: 812 } },
    { name: "ultra-wide on desktop", img: { width: 1579, height: 158 }, vp: { width: 1440, height: 900 } },
    { name: "portrait on mobile", img: { width: 246, height: 352 }, vp: { width: 375, height: 667 } },
    { name: "portrait on desktop", img: { width: 246, height: 352 }, vp: { width: 1440, height: 900 } },
    { name: "large diagram on mobile", img: { width: 1450, height: 962 }, vp: { width: 360, height: 640 } },
    { name: "small diagram on desktop", img: { width: 193, height: 168 }, vp: { width: 1280, height: 800 } },
  ];

  for (const c of cases) {
    const fitted = computeFittedImageSize(c.img, c.vp);
    assert.ok(fitted.width > 0 && fitted.height > 0, `${c.name}: expected positive fitted dims`);
    assert.ok(fitted.width <= c.vp.width, `${c.name}: fitted width must fit viewport`);
    assert.ok(fitted.height <= c.vp.height, `${c.name}: fitted height must fit viewport`);

    const originalRatio = c.img.width / c.img.height;
    const fittedRatio = fitted.width / fitted.height;
    assert.ok(
      Math.abs(originalRatio - fittedRatio) < 1e-6,
      `${c.name}: aspect ratio distorted (${originalRatio} vs ${fittedRatio})`
    );
  }

  assert.deepEqual(computeFittedImageSize({ width: 0, height: 100 }, { width: 500, height: 500 }), {
    width: 0,
    height: 0,
  });
  assert.deepEqual(computeFittedImageSize({ width: 100, height: 100 }, { width: 0, height: 500 }), {
    width: 0,
    height: 0,
  });
});

test("clampZoomScale and zoomAroundPoint enforce zoom limits and reset pan at 1x", () => {
  assert.equal(clampZoomScale(0.2), MIN_ZOOM_SCALE);
  assert.equal(clampZoomScale(1.0004), MIN_ZOOM_SCALE);
  assert.equal(clampZoomScale(99), MAX_ZOOM_SCALE);
  assert.equal(clampZoomScale(Number.NaN), MIN_ZOOM_SCALE);

  const viewport = { width: 400, height: 800 };
  const fitted = computeFittedImageSize({ width: 1200, height: 600 }, viewport);

  const zoomedIn = zoomAroundPoint({
    current: INITIAL_TRANSFORM,
    nextScale: 3,
    focalPointFromCenter: { x: 80, y: -20 },
    fittedSize: fitted,
    viewportSize: viewport,
  });

  assert.equal(zoomedIn.scale, 3);
  const maxPanAt3 = computeMaxPan(fitted, viewport, 3);
  assert.ok(Math.abs(zoomedIn.pan.x) <= maxPanAt3.x + 1e-6);
  assert.ok(Math.abs(zoomedIn.pan.y) <= maxPanAt3.y + 1e-6);

  // Zooming back to 1x always resets pan cleanly to center
  const reset = zoomAroundPoint({
    current: zoomedIn,
    nextScale: 0.5,
    focalPointFromCenter: { x: 80, y: -20 },
    fittedSize: fitted,
    viewportSize: viewport,
  });
  assert.deepEqual(reset, { scale: MIN_ZOOM_SCALE, pan: { x: 0, y: 0 } });
});

test("panning respects image boundaries so the image cannot become inaccessible off-screen", () => {
  const viewport = { width: 375, height: 812 };
  const fitted = computeFittedImageSize({ width: 1579, height: 158 }, viewport);

  // At default scale, maxPan is strictly zero on both axes
  assert.deepEqual(computeMaxPan(fitted, viewport, 1), { x: 0, y: 0 });
  assert.deepEqual(clampPan({ x: 500, y: -500 }, fitted, viewport, 1), { x: 0, y: 0 });

  // At 3x on a wide image on mobile, horizontal panning is bounded and vertical stays centered if <= viewport height
  const maxPan3 = computeMaxPan(fitted, viewport, 3);
  assert.ok(maxPan3.x > 0);
  assert.equal(maxPan3.y, 0);

  const clamped = clampPan({ x: 99999, y: 99999 }, fitted, viewport, 3);
  assert.equal(clamped.x, maxPan3.x);
  assert.equal(clamped.y, 0);

  const clampedNeg = clampPan({ x: -99999, y: -99999 }, fitted, viewport, 3);
  assert.equal(clampedNeg.x, -maxPan3.x);
  assert.equal(clampedNeg.y, 0);
});

test("mobile single tap closes anywhere (backdrop or image) unless interacting with controls, panning, or multi-touch", () => {
  const viewport = { width: 390, height: 844 };
  const center = { x: 195, y: 422 };
  const fitted = computeFittedImageSize({ width: 1000, height: 700 }, viewport);

  // 1. Single tap on nested image at 1x -> closes
  {
    const g = createGestureState();
    handleGesturePointerDown(g, {
      id: 1,
      pointerType: "touch",
      x: 200,
      y: 420,
      isControlTarget: false,
      isImageTarget: true,
      currentTransform: INITIAL_TRANSFORM,
      viewportCenter: center,
    });
    handleGesturePointerMove(g, {
      id: 1,
      x: 203,
      y: 422,
      currentTransform: INITIAL_TRANSFORM,
      fittedSize: fitted,
      viewportSize: viewport,
      viewportCenter: center,
    });
    const res = handleGesturePointerUp(g, { id: 1, currentTransform: INITIAL_TRANSFORM });
    assert.deepEqual(res, { gestureFinished: true, shouldCloseOnTap: true });
  }

  // 2. Single tap on backdrop -> closes
  {
    const g = createGestureState();
    handleGesturePointerDown(g, {
      id: 1,
      pointerType: "touch",
      x: 20,
      y: 20,
      isControlTarget: false,
      isImageTarget: false,
      currentTransform: INITIAL_TRANSFORM,
      viewportCenter: center,
    });
    const res = handleGesturePointerUp(g, { id: 1, currentTransform: INITIAL_TRANSFORM });
    assert.deepEqual(res, { gestureFinished: true, shouldCloseOnTap: true });
  }

  // 3. Single tap on zoom controls -> never closes
  {
    const g = createGestureState();
    handleGesturePointerDown(g, {
      id: 1,
      pointerType: "touch",
      x: 195,
      y: 800,
      isControlTarget: true,
      isImageTarget: false,
      currentTransform: INITIAL_TRANSFORM,
      viewportCenter: center,
    });
    const res = handleGesturePointerUp(g, { id: 1, currentTransform: INITIAL_TRANSFORM });
    assert.deepEqual(res, { gestureFinished: true, shouldCloseOnTap: false });
  }

  // 4. Panning gesture when zoomed -> updates pan within bounds and never triggers dismissal
  {
    const g = createGestureState();
    let transform = { scale: 2.5, pan: { x: 0, y: 0 } };
    handleGesturePointerDown(g, {
      id: 1,
      pointerType: "touch",
      x: 180,
      y: 400,
      isControlTarget: false,
      isImageTarget: true,
      currentTransform: transform,
      viewportCenter: center,
    });
    const moved = handleGesturePointerMove(g, {
      id: 1,
      x: 240,
      y: 430,
      currentTransform: transform,
      fittedSize: fitted,
      viewportSize: viewport,
      viewportCenter: center,
    });
    assert.ok(moved !== null);
    transform = moved;
    assert.ok(transform.pan.x > 0);
    const res = handleGesturePointerUp(g, { id: 1, currentTransform: transform });
    assert.deepEqual(res, { gestureFinished: true, shouldCloseOnTap: false });
  }

  // 5. Multi-touch pinch gesture -> zooms cleanly and lifting fingers sequentially NEVER triggers closing tap
  {
    const g = createGestureState();
    let transform = { ...INITIAL_TRANSFORM };

    // Finger 1 down
    handleGesturePointerDown(g, {
      id: 1,
      pointerType: "touch",
      x: 150,
      y: 422,
      isControlTarget: false,
      isImageTarget: true,
      currentTransform: transform,
      viewportCenter: center,
    });
    // Finger 2 down
    handleGesturePointerDown(g, {
      id: 2,
      pointerType: "touch",
      x: 240,
      y: 422,
      isControlTarget: false,
      isImageTarget: true,
      currentTransform: transform,
      viewportCenter: center,
    });

    // Pinch apart (distance 90 -> 270 = 3x zoom)
    const move1 = handleGesturePointerMove(g, {
      id: 1,
      x: 60,
      y: 422,
      currentTransform: transform,
      fittedSize: fitted,
      viewportSize: viewport,
      viewportCenter: center,
    });
    assert.ok(move1);
    transform = move1;
    const move2 = handleGesturePointerMove(g, {
      id: 2,
      x: 330,
      y: 422,
      currentTransform: transform,
      fittedSize: fitted,
      viewportSize: viewport,
      viewportCenter: center,
    });
    assert.ok(move2);
    transform = move2;
    assert.ok(Math.abs(transform.scale - 3) < 0.05, `Expected ~3x zoom, got ${transform.scale}`);

    // Finger 2 lifts first
    const up2 = handleGesturePointerUp(g, { id: 2, currentTransform: transform });
    assert.deepEqual(up2, { gestureFinished: false, shouldCloseOnTap: false });

    // Finger 1 lifts second -> must NOT close!
    const up1 = handleGesturePointerUp(g, { id: 1, currentTransform: transform });
    assert.deepEqual(up1, { gestureFinished: true, shouldCloseOnTap: false });
  }

  // 6. Pointer cancel never triggers tap close
  {
    const g = createGestureState();
    handleGesturePointerDown(g, {
      id: 1,
      pointerType: "touch",
      x: 100,
      y: 100,
      isControlTarget: false,
      isImageTarget: true,
      currentTransform: INITIAL_TRANSFORM,
      viewportCenter: center,
    });
    const res = handleGesturePointerUp(g, {
      id: 1,
      isCancel: true,
      currentTransform: INITIAL_TRANSFORM,
    });
    assert.deepEqual(res, { gestureFinished: true, shouldCloseOnTap: false });
  }
});

test("desktop mouse interactions distinguish backdrop clicks from image clicks and panning drags", () => {
  const viewport = { width: 1280, height: 800 };
  const center = { x: 640, y: 400 };
  const fitted = computeFittedImageSize({ width: 1000, height: 800 }, viewport);

  // Clicking backdrop on desktop -> closes
  {
    const g = createGestureState();
    handleGesturePointerDown(g, {
      id: 1,
      pointerType: "mouse",
      x: 20,
      y: 20,
      isControlTarget: false,
      isImageTarget: false,
      currentTransform: INITIAL_TRANSFORM,
      viewportCenter: center,
    });
    const res = handleGesturePointerUp(g, { id: 1, currentTransform: INITIAL_TRANSFORM });
    assert.deepEqual(res, { gestureFinished: true, shouldCloseOnTap: true });
  }

  // Clicking image on desktop -> does NOT accidentally close
  {
    const g = createGestureState();
    handleGesturePointerDown(g, {
      id: 1,
      pointerType: "mouse",
      x: 640,
      y: 400,
      isControlTarget: false,
      isImageTarget: true,
      currentTransform: INITIAL_TRANSFORM,
      viewportCenter: center,
    });
    const res = handleGesturePointerUp(g, { id: 1, currentTransform: INITIAL_TRANSFORM });
    assert.deepEqual(res, { gestureFinished: true, shouldCloseOnTap: false });
  }

  // Dragging zoomed image on desktop even if released outside image -> pans and does NOT close
  {
    const g = createGestureState();
    const transform = { scale: 2, pan: { x: 0, y: 0 } };
    handleGesturePointerDown(g, {
      id: 1,
      pointerType: "mouse",
      x: 640,
      y: 400,
      isControlTarget: false,
      isImageTarget: true,
      currentTransform: transform,
      viewportCenter: center,
    });
    const moved = handleGesturePointerMove(g, {
      id: 1,
      x: 540,
      y: 350,
      currentTransform: transform,
      fittedSize: fitted,
      viewportSize: viewport,
      viewportCenter: center,
    });
    assert.ok(moved);
    const res = handleGesturePointerUp(g, { id: 1, currentTransform: moved });
    assert.deepEqual(res, { gestureFinished: true, shouldCloseOnTap: false });
  }
});

test("pinch gesture helper handles simultaneous pinch and focal-point clamping", () => {
  const viewport = { width: 400, height: 800 };
  const center = { x: 200, y: 400 };
  const fitted = computeFittedImageSize({ width: 1200, height: 900 }, viewport);

  const metrics = getPinchMetrics({ x: 150, y: 400 }, { x: 250, y: 400 }, center);
  assert.equal(metrics.distance, 100);
  assert.deepEqual(metrics.midpointFromCenter, { x: 0, y: 0 });

  const pinchedMax = applyPinchGesture({
    initial: {
      distance: 100,
      midpointFromCenter: { x: 0, y: 0 },
      scale: 1,
      pan: { x: 0, y: 0 },
    },
    currentDistance: 1000,
    currentMidpointFromCenter: { x: 40, y: -30 },
    fittedSize: fitted,
    viewportSize: viewport,
  });

  assert.equal(pinchedMax.scale, MAX_ZOOM_SCALE);
  const maxPan = computeMaxPan(fitted, viewport, MAX_ZOOM_SCALE);
  assert.ok(Math.abs(pinchedMax.pan.x) <= maxPan.x + 1e-6);
  assert.ok(Math.abs(pinchedMax.pan.y) <= maxPan.y + 1e-6);
});

test("viewer integration reuses modal scroll lock, renders unoptimized high-res images, handles Escape, and covers both question and explanation placements", () => {
  const viewerSrc = fs.readFileSync(
    path.join(ROOT, "src", "components", "QuestionImageViewer.tsx"),
    "utf-8"
  );
  const gallerySrc = fs.readFileSync(
    path.join(ROOT, "src", "components", "QuestionImageGallery.tsx"),
    "utf-8"
  );
  const modalSrc = fs.readFileSync(
    path.join(ROOT, "src", "components", "ui", "Modal.tsx"),
    "utf-8"
  );
  const runnerSrc = fs.readFileSync(
    path.join(ROOT, "src", "components", "QuizRunner.tsx"),
    "utf-8"
  );
  const reviewSrc = fs.readFileSync(
    path.join(ROOT, "src", "components", "QuizReviewClient.tsx"),
    "utf-8"
  );
  const cardContentSrc = fs.readFileSync(
    path.join(ROOT, "src", "components", "QuestionCardContent.tsx"),
    "utf-8"
  );

  // Modal utilities reused cleanly
  assert.ok(modalSrc.includes("export function lockBodyScroll"));
  assert.ok(modalSrc.includes("export function unlockBodyScroll"));
  assert.ok(viewerSrc.includes("lockBodyScroll"));
  assert.ok(viewerSrc.includes("unlockBodyScroll"));

  // Accessibility & keyboard integration
  assert.ok(viewerSrc.includes('role="dialog"'));
  assert.ok(viewerSrc.includes('aria-modal="true"'));
  assert.ok(viewerSrc.includes('e.key === "Escape"'));
  assert.ok(viewerSrc.includes("e.stopPropagation()"));
  assert.ok(viewerSrc.includes('dir="rtl"'));

  // High-resolution unoptimized original image & touch isolation
  assert.ok(viewerSrc.includes("unoptimized"));
  assert.ok(viewerSrc.includes('touchAction: "none"'));
  assert.ok(viewerSrc.includes('data-viewer-controls="true"'));
  assert.ok(viewerSrc.includes("onPointerDownCapture"));
  assert.ok(viewerSrc.includes("startedInControlsRef"));

  // Gallery triggers fullscreen viewer for both question and explanation placements via shared QuestionCardContent
  assert.ok(gallerySrc.includes("<QuestionImageViewer"));
  assert.ok(gallerySrc.includes("onClick={() => onOpen(image)}"));
  assert.ok(runnerSrc.includes("<QuestionCardContent"));
  assert.ok(reviewSrc.includes("<QuestionCardContent"));
  assert.ok(cardContentSrc.includes('placement="question"'));
  assert.ok(cardContentSrc.includes('placement="explanation"'));
});
