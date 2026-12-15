export const MIN_ZOOM_SCALE = 1;
export const MAX_ZOOM_SCALE = 5;
export const ZOOM_BUTTON_STEP = 0.5;
export const WHEEL_ZOOM_SENSITIVITY = 0.002;
export const TAP_MOVE_THRESHOLD_PX = 8;

export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface ViewerTransform {
  scale: number;
  pan: Point;
}

export interface PinchSnapshot {
  distance: number;
  midpointFromCenter: Point;
  scale: number;
  pan: Point;
}

export type PointerKind = "mouse" | "touch" | "pen" | (string & {});

export interface ActivePointer {
  id: number;
  pointerType: PointerKind;
  startX: number;
  startY: number;
  x: number;
  y: number;
}

export interface GestureState {
  pointers: Map<number, ActivePointer>;
  wasMultiTouch: boolean;
  hasMovedBeyondTap: boolean;
  startedOnControls: boolean;
  startedOnImage: boolean;
  lastPointerType: PointerKind | null;
  panAnchor: Point | null;
  pinchStart: PinchSnapshot | null;
}

export const INITIAL_TRANSFORM: ViewerTransform = {
  scale: MIN_ZOOM_SCALE,
  pan: { x: 0, y: 0 },
};

export function createGestureState(): GestureState {
  return {
    pointers: new Map(),
    wasMultiTouch: false,
    hasMovedBeyondTap: false,
    startedOnControls: false,
    startedOnImage: false,
    lastPointerType: null,
    panAnchor: null,
    pinchStart: null,
  };
}

/**
 * Clamps a zoom scale factor within sensible bounds and snaps near-1x
 * floating-point drift back to exact fit-to-screen scale.
 */
export function clampZoomScale(
  scale: number,
  minScale = MIN_ZOOM_SCALE,
  maxScale = MAX_ZOOM_SCALE
): number {
  if (!Number.isFinite(scale)) return minScale;
  const clamped = Math.min(maxScale, Math.max(minScale, scale));
  return Math.abs(clamped - minScale) < 0.001 ? minScale : clamped;
}

/**
 * Computes the fitted image dimensions inside the available viewport
 * while preserving the original aspect ratio without cropping or distortion.
 */
export function computeFittedImageSize(
  imageSize: Size,
  viewportSize: Size,
  padding: { x: number; y: number } = { x: 16, y: 56 }
): Size {
  if (
    !Number.isFinite(imageSize.width) ||
    !Number.isFinite(imageSize.height) ||
    !Number.isFinite(viewportSize.width) ||
    !Number.isFinite(viewportSize.height) ||
    imageSize.width <= 0 ||
    imageSize.height <= 0 ||
    viewportSize.width <= 0 ||
    viewportSize.height <= 0
  ) {
    return { width: 0, height: 0 };
  }

  const effectivePadX = Math.min(Math.max(0, padding.x), viewportSize.width * 0.15);
  const effectivePadY = Math.min(Math.max(0, padding.y), viewportSize.height * 0.2);

  const availWidth = Math.max(1, viewportSize.width - effectivePadX * 2);
  const availHeight = Math.max(1, viewportSize.height - effectivePadY * 2);

  const fitScale = Math.min(
    availWidth / imageSize.width,
    availHeight / imageSize.height
  );

  return {
    width: imageSize.width * fitScale,
    height: imageSize.height * fitScale,
  };
}

/**
 * Computes symmetric pan bounds around viewport center so the image edges
 * stay reachable without dragging the image permanently outside the viewport.
 */
export function computeMaxPan(
  fittedSize: Size,
  viewportSize: Size,
  scale: number
): Point {
  if (
    fittedSize.width <= 0 ||
    fittedSize.height <= 0 ||
    viewportSize.width <= 0 ||
    viewportSize.height <= 0 ||
    !Number.isFinite(scale) ||
    scale <= MIN_ZOOM_SCALE
  ) {
    return { x: 0, y: 0 };
  }

  const scaledWidth = fittedSize.width * scale;
  const scaledHeight = fittedSize.height * scale;

  return {
    x: Math.max(0, (scaledWidth - viewportSize.width) / 2),
    y: Math.max(0, (scaledHeight - viewportSize.height) / 2),
  };
}

/**
 * Clamps a pan offset to the valid image boundaries for the current scale.
 */
export function clampPan(
  pan: Point,
  fittedSize: Size,
  viewportSize: Size,
  scale: number
): Point {
  const maxPan = computeMaxPan(fittedSize, viewportSize, scale);
  const safeX = Number.isFinite(pan.x) ? pan.x : 0;
  const safeY = Number.isFinite(pan.y) ? pan.y : 0;

  return {
    x: maxPan.x === 0 ? 0 : Math.min(maxPan.x, Math.max(-maxPan.x, safeX)),
    y: maxPan.y === 0 ? 0 : Math.min(maxPan.y, Math.max(-maxPan.y, safeY)),
  };
}

/**
 * Updates zoom scale while preserving the image point under a focal offset
 * (measured relative to the viewport center) and clamping pan to boundaries.
 */
export function zoomAroundPoint(params: {
  current: ViewerTransform;
  nextScale: number;
  focalPointFromCenter?: Point;
  fittedSize: Size;
  viewportSize: Size;
  minScale?: number;
  maxScale?: number;
}): ViewerTransform {
  const minScale = params.minScale ?? MIN_ZOOM_SCALE;
  const maxScale = params.maxScale ?? MAX_ZOOM_SCALE;
  const targetScale = clampZoomScale(params.nextScale, minScale, maxScale);

  if (targetScale <= minScale) {
    return { scale: minScale, pan: { x: 0, y: 0 } };
  }

  const focal = params.focalPointFromCenter ?? { x: 0, y: 0 };
  const currentScale =
    Number.isFinite(params.current.scale) && params.current.scale > 0
      ? params.current.scale
      : minScale;

  const imagePointX = (focal.x - params.current.pan.x) / currentScale;
  const imagePointY = (focal.y - params.current.pan.y) / currentScale;

  const rawPan = {
    x: focal.x - imagePointX * targetScale,
    y: focal.y - imagePointY * targetScale,
  };

  return {
    scale: targetScale,
    pan: clampPan(rawPan, params.fittedSize, params.viewportSize, targetScale),
  };
}

/**
 * Computes two-pointer distance and midpoint relative to a viewport center.
 */
export function getPinchMetrics(
  p1: Point,
  p2: Point,
  viewportCenter: Point
): { distance: number; midpointFromCenter: Point } {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  return {
    distance: Math.hypot(dx, dy),
    midpointFromCenter: {
      x: (p1.x + p2.x) / 2 - viewportCenter.x,
      y: (p1.y + p2.y) / 2 - viewportCenter.y,
    },
  };
}

/**
 * Applies a two-finger pinch-zoom + simultaneous pan update relative to the
 * initial pinch snapshot so continuous gestures remain drift-free and bounded.
 */
export function applyPinchGesture(params: {
  initial: PinchSnapshot;
  currentDistance: number;
  currentMidpointFromCenter: Point;
  fittedSize: Size;
  viewportSize: Size;
  minScale?: number;
  maxScale?: number;
}): ViewerTransform {
  const minScale = params.minScale ?? MIN_ZOOM_SCALE;
  const maxScale = params.maxScale ?? MAX_ZOOM_SCALE;

  if (
    !Number.isFinite(params.initial.distance) ||
    params.initial.distance <= 0 ||
    !Number.isFinite(params.currentDistance) ||
    params.currentDistance <= 0
  ) {
    return {
      scale: clampZoomScale(params.initial.scale, minScale, maxScale),
      pan: clampPan(
        params.initial.pan,
        params.fittedSize,
        params.viewportSize,
        params.initial.scale
      ),
    };
  }

  const ratio = params.currentDistance / params.initial.distance;
  const targetScale = clampZoomScale(
    params.initial.scale * ratio,
    minScale,
    maxScale
  );

  if (targetScale <= minScale) {
    return { scale: minScale, pan: { x: 0, y: 0 } };
  }

  const imagePointX =
    (params.initial.midpointFromCenter.x - params.initial.pan.x) /
    params.initial.scale;
  const imagePointY =
    (params.initial.midpointFromCenter.y - params.initial.pan.y) /
    params.initial.scale;

  const rawPan = {
    x: params.currentMidpointFromCenter.x - imagePointX * targetScale,
    y: params.currentMidpointFromCenter.y - imagePointY * targetScale,
  };

  return {
    scale: targetScale,
    pan: clampPan(rawPan, params.fittedSize, params.viewportSize, targetScale),
  };
}

/**
 * Starts tracking a pointer down inside the viewer gesture state.
 */
export function handleGesturePointerDown(
  state: GestureState,
  input: {
    id: number;
    pointerType: PointerKind;
    x: number;
    y: number;
    isControlTarget: boolean;
    isImageTarget: boolean;
    currentTransform: ViewerTransform;
    viewportCenter: Point;
  }
): void {
  if (state.pointers.size === 0) {
    state.wasMultiTouch = false;
    state.hasMovedBeyondTap = false;
    state.startedOnControls = input.isControlTarget;
    state.startedOnImage = input.isImageTarget;
    state.lastPointerType = input.pointerType;
  }

  state.pointers.set(input.id, {
    id: input.id,
    pointerType: input.pointerType,
    startX: input.x,
    startY: input.y,
    x: input.x,
    y: input.y,
  });

  if (state.pointers.size >= 2) {
    state.wasMultiTouch = true;
    state.panAnchor = null;
    const [first, second] = Array.from(state.pointers.values());
    const metrics = getPinchMetrics(first, second, input.viewportCenter);
    state.pinchStart = {
      distance: Math.max(1, metrics.distance),
      midpointFromCenter: metrics.midpointFromCenter,
      scale: input.currentTransform.scale,
      pan: { ...input.currentTransform.pan },
    };
  } else {
    state.pinchStart = null;
    state.panAnchor = { ...input.currentTransform.pan };
  }
}

/**
 * Processes pointer movement for tap-threshold tracking, single-pointer panning,
 * and two-pointer pinch-to-zoom. Returns an updated transform when applicable.
 */
export function handleGesturePointerMove(
  state: GestureState,
  input: {
    id: number;
    x: number;
    y: number;
    currentTransform: ViewerTransform;
    fittedSize: Size;
    viewportSize: Size;
    viewportCenter: Point;
  }
): ViewerTransform | null {
  const pointer = state.pointers.get(input.id);
  if (!pointer) return null;

  pointer.x = input.x;
  pointer.y = input.y;

  if (
    Math.hypot(pointer.x - pointer.startX, pointer.y - pointer.startY) >
    TAP_MOVE_THRESHOLD_PX
  ) {
    state.hasMovedBeyondTap = true;
  }

  if (state.startedOnControls) {
    return null;
  }

  if (state.pointers.size >= 2 && state.pinchStart) {
    const [first, second] = Array.from(state.pointers.values());
    const metrics = getPinchMetrics(first, second, input.viewportCenter);
    return applyPinchGesture({
      initial: state.pinchStart,
      currentDistance: metrics.distance,
      currentMidpointFromCenter: metrics.midpointFromCenter,
      fittedSize: paramsOrDefaultSize(input.fittedSize),
      viewportSize: paramsOrDefaultSize(input.viewportSize),
    });
  }

  if (
    state.pointers.size === 1 &&
    !state.wasMultiTouch &&
    state.panAnchor &&
    input.currentTransform.scale > MIN_ZOOM_SCALE
  ) {
    const deltaX = pointer.x - pointer.startX;
    const deltaY = pointer.y - pointer.startY;
    return {
      scale: input.currentTransform.scale,
      pan: clampPan(
        {
          x: state.panAnchor.x + deltaX,
          y: state.panAnchor.y + deltaY,
        },
        input.fittedSize,
        input.viewportSize,
        input.currentTransform.scale
      ),
    };
  }

  return null;
}

function paramsOrDefaultSize(size: Size): Size {
  return {
    width: Number.isFinite(size.width) ? size.width : 0,
    height: Number.isFinite(size.height) ? size.height : 0,
  };
}

/**
 * Ends tracking for a pointer (up or cancel) and returns whether the completed
 * gesture qualifies as a clean closing tap/click.
 */
export function handleGesturePointerUp(
  state: GestureState,
  input: {
    id: number;
    isCancel?: boolean;
    currentTransform: ViewerTransform;
  }
): { gestureFinished: boolean; shouldCloseOnTap: boolean } {
  state.pointers.delete(input.id);

  if (state.pointers.size === 1) {
    // One finger remains down after a multi-touch interaction: rebase its anchor
    // without clearing `wasMultiTouch` so lifting it later never triggers a tap close.
    state.pinchStart = null;
    const [remaining] = Array.from(state.pointers.values());
    remaining.startX = remaining.x;
    remaining.startY = remaining.y;
    state.panAnchor = { ...input.currentTransform.pan };
    return { gestureFinished: false, shouldCloseOnTap: false };
  }

  if (state.pointers.size > 1) {
    return { gestureFinished: false, shouldCloseOnTap: false };
  }

  const isTouchLike =
    state.lastPointerType === "touch" || state.lastPointerType === "pen";

  const shouldCloseOnTap =
    !input.isCancel &&
    !state.startedOnControls &&
    !state.wasMultiTouch &&
    !state.hasMovedBeyondTap &&
    (isTouchLike ? true : !state.startedOnImage);

  state.pinchStart = null;
  state.panAnchor = null;

  return {
    gestureFinished: true,
    shouldCloseOnTap,
  };
}
