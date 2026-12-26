import { MathUtils, Vector2, type PlaneGeometry, type Vector4 } from 'three';
import type { GarmentAnchors, WarpPoseInput } from './clothWarpEngine';

// Photo coordinates run top to bottom. Each sleeve row runs from outside to inside.
type Section = [number, number, number, number];
export interface TopPattern {
  hem: [number, number, number];
  cuffs: [Section, Section];
  elbows?: [Section, Section];
  biceps?: [Section, Section];
  topV?: number; // top edge of collar/shoulder in image space [0..1], y=0 top
  openNeck?: boolean;
  useShaderNeckCutout?: boolean; // opt-in only for flat-lays with opaque interior back-collar
  collarHalfW?: number; // optional normalized half-width of front neck opening for shader cutout
  topLiftScale?: number; // optional scale for collar lift above shoulder line
  pitDepth: number;
  chestHalf: number;
  hemDrop: number;
  shoulderRise?: number; // local lift of the outer shoulder in shoulder spans
  // Illustrative cut in shoulder-relative units; independent of Fit measurements.
  drape?: { waist: number; flare: number; sleeve: number; lift: number; roundness: number };
}

const { clamp, lerp, smoothstep } = MathUtils;
const shoulderRow = 10;
const pitRow = shoulderRow + 12;

// Pre-allocated scratch vectors for hot-loop reuse (avoids per-frame GC spikes)
const _origin2 = new Vector2(0, 0);
const _perp2 = new Vector2();
const _uv2 = new Vector2();
const _offset2 = new Vector2();
const _p2 = new Vector2();
const _endUV2 = new Vector2();
const _bendUV2 = new Vector2();
const _upperUV2 = new Vector2();
const _seamPt2 = new Vector2();
const _seamOff2 = new Vector2();
const _shA2 = new Vector2();
const _shB2 = new Vector2();

export interface SleeveMotion {
  time: number;
  angle: number;
  length: number;
  bend: number;
  reach: number;
  lastElbow: number;
  lastWrist: number;
  lastCx?: number;
  hemSway?: number;
  hemVel?: number;
}

// Keep limb state in shoulder spans so zoom and translation need no extra filter.
function followArm(previous: SleeveMotion | undefined, now: number, sign: number,
  elbow: Vector2 | null, wrist: Vector2 | null, size: number, pitWidth: number, long: boolean) {
  const pivot = new Vector2(sign * .5, 0);
  const extend = (a: number, d: number) => new Vector2(sign * Math.sin(a) * d, Math.cos(a) * d);
  const reset = !previous || now < previous.time || now - previous.time > 400;
  const motion = !reset ? previous : {
    time: now, angle: .16, length: .71, bend: 0, reach: .62,
    lastElbow: -Infinity, lastWrist: -Infinity,
  };
  const dt = now - motion.time;
  const response = (ms: number) => reset ? 1 : 1 - Math.exp(-dt / ms);
  motion.time = now;
  const arm = elbow?.clone().sub(pivot);
  const distance = arm?.length() ?? 0;
  const valid = arm && distance > .15 && distance < 1.15;
  const hand = long && wrist && wrist.distanceTo(pivot) < 1.75 ? wrist : null;
  if (valid) motion.lastElbow = now;
  if (valid || now - motion.lastElbow > 110) {
    const axis = valid ? arm : hand?.clone().sub(pivot);
    // When the arm passes vertical above the shoulder, atan2 wraps at +/- pi.
    let target = axis && axis.length() > .13 ? Math.atan2(sign * axis.x, axis.y) : .16;
    if (target < -2.4) target += 2 * Math.PI;
    target = clamp(target, long ? -.22 : -.08, 2.55);
    const fast = smoothstep(Math.abs(target - motion.angle), .025, .24);
    motion.angle = lerp(motion.angle, target, response(valid ? lerp(54, 14, fast) : 185));
    motion.length = lerp(motion.length, valid ? clamp(distance, .46, .88) : .71,
      response(valid ? 55 : 230));
  }
  const joint = pivot.clone().add(extend(motion.angle, motion.length));
  // The elbow is a joint center, not the outer edge of the torso. Keep the
  // rest-pose clearance only as a fallback when the elbow isn't tracked.
  if (long) {
    const returnToRest = smoothstep(now - motion.lastElbow, 110, 300);
    const floor = lerp(.45, pitWidth + .09 * size, returnToRest);
    if (valid && elbow) {
      const error = joint.distanceTo(elbow);
      const correction = Math.min(.72 * smoothstep(error, .012, .085), .105 / Math.max(error, .001));
      joint.lerp(elbow, correction);
    }
    joint.x = sign * Math.max(sign * joint.x, floor);
  }
  const forearm = hand?.clone().sub(joint);
  const reach = forearm?.length() ?? 0;
  if (forearm && reach > .12 && reach < 1.18) {
    motion.lastWrist = now;
    const delta = Math.atan2(sign * forearm.x, forearm.y) - motion.angle;
    let bend = Math.atan2(Math.sin(delta), Math.cos(delta));
    if (Math.abs(bend - motion.bend) > Math.PI && Math.abs(bend) > 2.6) {
      bend = Math.sign(motion.bend) * Math.abs(bend);
    }
    motion.bend = lerp(motion.bend, clamp(bend, -2.52, 2.52), response(22));
    motion.reach = lerp(motion.reach, clamp(reach, .32, .84), response(38));
  } else if (now - motion.lastWrist > 110) {
    motion.bend = lerp(motion.bend, 0, response(160));
    motion.reach = lerp(motion.reach, .62, response(210));
  }
  const tip = long ? joint.clone().add(extend(motion.angle + motion.bend, motion.reach))
    : pivot.clone().add(extend(motion.angle, Math.min(.31 + motion.length * .28, motion.length * .8) * size));
  if (long && hand && reach > .12 && reach < 1.18) {
    // Keep the filtered bend at rest and close the remaining lag at the cuff.
    const error = tip.distanceTo(hand);
    tip.lerp(hand, Math.min(.8 * smoothstep(error, .01, .065), .12 / Math.max(error, .001)));
  } else if (!long) {
    tip.x = sign * Math.max(sign * tip.x, pitWidth + .14 * size);
  }
  return { motion, joint, tip, lift: smoothstep(motion.angle, .28, 2.35) };
}

// Sweep cross sections along a tangent arc. Limit the inner radius on tight bends
// so adjacent rows cannot reverse direction at the elbow.
function sleeveRows(root: Vector2, elbow: Vector2, tip: Vector2, sign: number,
  size: number, count: number, long: boolean) {
  const first = (long ? elbow : tip).clone().sub(root);
  const second = long ? tip.clone().sub(elbow) : first.clone();
  const upperLength = first.length(), lowerLength = second.length();
  first.normalize();
  second.normalize();
  const turn = Math.atan2(first.cross(second), first.dot(second));
  const tangent = Math.tan(Math.abs(turn) / 2);
  const trim = Math.min(.21 * size * tangent, .42 * Math.min(upperLength, lowerLength));
  const radius = tangent > .001 ? trim / tangent : Infinity;
  const entry = elbow.clone().addScaledVector(first, -trim);
  const center = entry.clone();
  if (Number.isFinite(radius)) {
    _perp2.set(-first.y, first.x);
    center.addScaledVector(_perp2, Math.sign(turn) * radius);
  }
  return Array.from({ length: count + 1 }, (_, row) => {
    const t = row / count;
    const distance = (2 * t - 1) * (t < .5 ? upperLength : lowerLength);
    const direction = (distance < 0 ? first : second).clone();
    const point = long ? elbow.clone().addScaledVector(direction, distance) : root.clone().lerp(tip, t);
    if (trim > .0001 && Math.abs(distance) < trim && Number.isFinite(radius)) {
      const angle = turn * (.5 + distance / (2 * trim));
      point.copy(entry).rotateAround(center, angle);
      direction.copy(first).rotateAround(_origin2, angle);
    }
    // Preserve the wrist opening while allowing room through bicep and elbow.
    const width = size * (long ? lerp(.18, .151, smoothstep(t, 0, .5)) - .042 * smoothstep(t, .5, 1)
      : lerp(.166, .148, t));
    const normal = new Vector2(direction.y * sign, -direction.x * sign);
    const inner = Math.min(width, radius * .86);
    const fold = 1 - smoothstep(Math.abs(distance), trim, trim + .13);
    return { point, normal, width, inset: (width - inner) * fold, inside: -Math.sign(turn) * sign };
  });
}

export function warpTopPanels(
  pose: WarpPoseInput, anchors: GarmentAnchors, pattern: TopPattern,
  torso: PlaneGeometry, sleeves: PlaneGeometry[], state: SleeveMotion[],
  bounds?: { minX: number; minY: number; maxX: number; maxY: number },
  surface?: { form: Vector4; axes: Vector4[] },
) {
  const { sLeft, sRight, sizeMultiplier: size } = pose;
  const dx = sRight.x - sLeft.x;
  const dy = sRight.y - sLeft.y;
  const span = Math.hypot(dx, dy);
  const roll = clamp(Math.atan2(dy, dx), -.42, .42);
  const cos = Math.cos(roll), sin = Math.sin(roll);
  const cx = (sLeft.x + sRight.x) / 2, cy = (sLeft.y + sRight.y) / 2;
  // Body coordinates: one shoulder span, positive down. Project back at z=0.
  function local(point: typeof pose.face) {
    if (!point || !Number.isFinite(point.x + point.y)) return null;
    return new Vector2(((point.x - cx) * cos + (point.y - cy) * sin) / span,
      ((point.x - cx) * sin - (point.y - cy) * cos) / span);
  }
  if (bounds) {
    bounds.minX = bounds.minY = Infinity;
    bounds.maxX = bounds.maxY = -Infinity;
  }
  function write(geo: PlaneGeometry, i: number, u: number, v: number, x: number, y: number, z = 0) {
    geo.attributes.uv.setXY(i, u, 1 - v);
    const px = cx + span * (x * cos + y * sin), py = cy + span * (x * sin - y * cos);
    geo.attributes.position.setXYZ(i, px, py, z);
    if (bounds) {
      if (px < bounds.minX) bounds.minX = px;
      if (px > bounds.maxX) bounds.maxX = px;
      if (py < bounds.minY) bounds.minY = py;
      if (py > bounds.maxY) bounds.maxY = py;
    }
  }

  const face = local(pose.face);
  const neckX = clamp((face?.x ?? 0) * .18, -.055, .055);
  const neckY = clamp((face?.y ?? -.5) * .21, -.146, -.073);
  const hipL = local(pose.hipLeft), hipR = local(pose.hipRight);
  const hipY = hipL && hipR ? (hipL.y + hipR.y) / 2 : 0;
  const hipWeight = smoothstep(hipY, .75, 1.06) * (1 - smoothstep(hipY, 1.65, 2));
  const lean = hipL && hipR ? clamp((hipL.x + hipR.x) / 2, -.3, .3) * hipWeight : 0;
  const drop = pattern.hemDrop * (1 + (size - 1) * .65 + hipWeight * (hipY - 1.32) * .38);
  const ease = clamp(((pose.chestToShoulder ?? 2.2) - 2.2) * .09, -.035, .05);
  const halfChest = (pattern.chestHalf + ease) * size;
  const halfShoulder = .575 + (size - 1) * .25;
  // Keep gentle torso width near the armpit to avoid pinching shirts/tees inward.
  const pitWidth = halfChest - .032;
  const long = !!pattern.elbows;
  const now = pose.timestampMs ?? performance.now();
  const arms = sleeves.map((_, side) => {
    const arm = followArm(state[side], now, side ? 1 : -1,
      local(side ? pose.elbowRight : pose.elbowLeft),
      local(side ? pose.wristRight : pose.wristLeft), size, pitWidth, long);
    state[side] = arm.motion;
    return arm;
  });
  // Subtle damped spring inertia on lower hem reacting to horizontal torso motion
  const primaryMotion = state[0];
  let hemSway = 0;
  if (primaryMotion) {
    const prevCx = primaryMotion.lastCx ?? cx;
    const prevSway = primaryMotion.hemSway ?? 0;
    const prevVel = primaryMotion.hemVel ?? 0;
    const vx = clamp((cx - prevCx) / Math.max(span, 0.08), -0.25, 0.25);
    const nextVel = prevVel * 0.78 - vx * 0.42 - prevSway * 0.24;
    hemSway = clamp(prevSway + nextVel, -0.055, 0.055);
    primaryMotion.lastCx = cx;
    primaryMotion.hemSway = hemSway;
    primaryMotion.hemVel = nextVel;
  }
  // Keep projection on the existing z=0 plane so cuffs and hand masks stay registered.
  const turn = clamp((pose.shoulderDepth ?? 0) / span, -.65, .65);
  const cut = pattern.drape;
  const leftLift = arms[0].lift, rightLift = arms[1].lift;
  surface?.form.set(turn, leftLift, rightLift, long ? .28 : .84);
  const [hemL, hemR, hemV] = pattern.hem;
  const shoulderV = anchors.shoulderLeft[1];
  const pitV = anchors.armpitY!;
  const neckU = anchors.collarDip[0];
  const shoulderY = -.065;
  const cols = torso.parameters.widthSegments;
  const rows = torso.parameters.heightSegments;
  const topV = pattern.topV ?? Math.max(0.01, Math.min(0.14, shoulderV - 0.06));
  const liftScale = pattern.topLiftScale ?? 2.15;
  for (let row = 0; row <= rows; row++) {
    const upper = Math.min(1, row / shoulderRow);
    const seam = clamp((row - shoulderRow) / (pitRow - shoulderRow), 0, 1);
    const lower = Math.max(0, (row - pitRow) / (rows - pitRow));
    const v = lerp(topV, shoulderV, upper) + seam * (pitV - shoulderV) + lower * (hemV - pitV);
    const left = lerp(lerp(anchors.shoulderLeft[0], anchors.torsoLeftX!, seam), hemL, lower);
    const right = lerp(lerp(anchors.shoulderRight[0], anchors.torsoRightX!, seam), hemR, lower);
    // Round the armhole into the chest. Knit follows the waist more than denim.
    const width = lerp(halfShoulder, pitWidth, smoothstep(seam, 0, 1))
      + .055 * smoothstep(lower, 0, .22)
      + halfChest * ((cut?.flare ?? .055) * lower - (cut?.waist ?? .038) * Math.sin(Math.PI * lower));
    const centerY = lerp(shoulderY, pattern.pitDepth, seam) + lower * (drop - pattern.pitDepth);
    const neckWeight = 1 - smoothstep(seam, 0, 1);
    const belowChest = smoothstep(lower, 0, .8);
    const pull = (cut?.lift ?? .04) * smoothstep(lower, 0, .36);
    const depth = (cut?.roundness ?? .06) * (1 - .32 * belowChest);
    const sideWeight = 1 - smoothstep(lower, 0, .38);
    const shoulderBand = (pattern.shoulderRise ?? 0) * (1 - smoothstep(seam, .05, .84));
    for (let col = 0; col <= cols; col++) {
      const across = 2 * col / cols - 1;
      const radial = Math.abs(across);
      const u = lerp(neckU, across < 0 ? left : right, radial);
      const neck = neckWeight * (1 - smoothstep(radial, .18, 1));
      const flank = smoothstep(radial, .52, 1);
      const outer = flank * sideWeight;
      const lift = arms[across < 0 ? 0 : 1].lift;
      const cap = outer * (1 - seam);
      // Keep the neck and center print fixed. Round the shoulder before it
      // meets the sleeve, easing off as the existing raised-arm lift takes over.
      const shoulder = shoulderBand * smoothstep(radial, .42, .78)
        * (1 - .24 * smoothstep(radial, .78, 1)) * (1 - .4 * lift);
      // Roll the print around the sides, leaving the center nearly affine.
      // Taper perspective at the neck and at the shared armhole vertices.
      const crown = 1 - across * across;
      const projected = across * (1 + depth * crown * (1 - neck));
      const x = width * projected + lean * Math.max(0, centerY) / drop + neck * neckX
        + across * cap * .028 - turn * (.085 - .02 * belowChest) * crown * (1 - neck)
        + hemSway * lower * lower;
      // Arm tension spreads down the side seam and lifts the hem asymmetrically.
      // Collar lifts smoothly near the neck (radial 0..0.34) and tapers down toward the sleeve seam
      // (radial -> 0.94), eliminating square vertical shoulder straps.
      const tension = lerp(leftLift, rightLift, .5 + .5 * across);
      const collarRiseProfile = 1 - smoothstep(radial, 0.34, 0.94);
      const rawAbove = Math.max(-0.18, Math.min(0, v - shoulderV) * liftScale);
      const aboveLift = rawAbove * (0.20 + 0.80 * collarRiseProfile);
      const y = centerY + neck * (neckY - shoulderY) + aboveLift
        - shoulder - cap * .018 - outer * lift * lerp(.085, .155, seam)
        - pull * tension * (.32 + .68 * flank) + .014 * belowChest * crown;
      // Mild cylindrical depth curvature on central chest while keeping seam/edges at z=0
      const zCurve = span * 0.028 * crown * (1 - neck) * (1 - flank);
      write(torso, row * (cols + 1) + col, u, v, x, y, zCurve);
    }
  }

  sleeves.forEach((geo, side) => {
    const sign = side ? 1 : -1;
    const { joint, tip, lift } = arms[side];
    const cuff = pattern.cuffs[side];
    const bend = pattern.elbows?.[side];
    const acrossCount = geo.parameters.widthSegments;
    const alongCount = geo.parameters.heightSegments;
    // Sweep from the moving seam itself, including torso lean and arm lift.
    const mid = (shoulderRow + acrossCount / 2) * (cols + 1) + (side ? cols : 0);
    const root = local({ x: torso.attributes.position.getX(mid), y: torso.attributes.position.getY(mid) })!;
    const sections = sleeveRows(root, joint, tip, sign, size * (cut?.sleeve ?? 1), alongCount, long);
    // Match the outgoing tangent of the torso at the sleeve head. The sweep
    // otherwise starts straight toward the elbow, producing a sharp corner.
    const outerEdge = shoulderRow * (cols + 1) + (side ? cols : 0);
    const localInto = (xVal: number, yVal: number, out: Vector2) =>
      out.set(((xVal - cx) * cos + (yVal - cy) * sin) / span,
        ((xVal - cx) * sin - (yVal - cy) * cos) / span);
    localInto(torso.attributes.position.getX(outerEdge), torso.attributes.position.getY(outerEdge), _shA2);
    localInto(torso.attributes.position.getX(outerEdge - sign * 2), torso.attributes.position.getY(outerEdge - sign * 2), _shB2);
    const tangent = _shA2.sub(_shB2).normalize();
    const run = long ? .26 : .54;
    const initial = _p2.copy(sections[1].point).sub(root).multiplyScalar(alongCount);
    tangent.multiplyScalar(clamp(initial.length(), .32, 1.15)).sub(initial).clampLength(0, .95);
    // Project the two existing sleeve cross-section directions into screen space.
    const start = sections[0].normal, end = sections[alongCount].normal;
    surface?.axes[side].set(start.x * cos + start.y * sin, start.x * sin - start.y * cos,
      end.x * cos + end.y * sin, end.x * sin - end.y * cos);
    for (let col = 0; col <= acrossCount; col++) {
      // Copy the complete armhole edge (UV and position) from the torso.
      const edge = (shoulderRow + col) * (cols + 1) + (side ? cols : 0);
      const u = torso.attributes.uv.getX(edge), v = 1 - torso.attributes.uv.getY(edge);
      const x = torso.attributes.position.getX(edge), y = torso.attributes.position.getY(edge);
      const t = col / acrossCount;
      _endUV2.set(lerp(cuff[0], cuff[2], t), lerp(cuff[1], cuff[3], t));
      const hasBend = !!bend;
      if (bend) _bendUV2.set(lerp(bend[0], bend[2], t), lerp(bend[1], bend[3], t));
      const hasUpper = !!pattern.biceps;
      if (pattern.biceps) {
        const bi = pattern.biceps[side];
        _upperUV2.set(lerp(bi[0], bi[2], t), lerp(bi[1], bi[3], t));
      }
      const across = 1 - 2 * t;
      const outerWeight = smoothstep(across, 0, 1);
      localInto(x, y, _seamPt2);
      _seamOff2.copy(_seamPt2).sub(root);
      const seamRadius = _seamOff2.length();
      for (let row = 0; row <= alongCount; row++) {
        const along = row / alongCount;
        const a = long ? Math.min(1, 2 * along) : along;
        const b = long ? Math.max(0, 2 * along - 1) : 0;
        _uv2.set(u, v);
        if (hasUpper && hasBend) {
          _uv2.lerp(_upperUV2, Math.min(1, 2 * a)).lerp(_bendUV2, Math.max(0, 2 * a - 1)).lerp(_endUV2, b);
        } else _uv2.lerp(_endUV2, along);
        const { point, normal, width, inset, inside } = sections[row];
        const reach = long ? .28 : .84;
        const blend = smoothstep(along, 0, reach);
        const edgeWidth = across * inside > 0 ? width - inset : width;
        const rounded = across * (1 + .075 * (1 - across * across) * (1 - along));
        _offset2.copy(_seamOff2).lerp(_p2.copy(normal).multiplyScalar(rounded * edgeWidth), blend);
        const radius = lerp(seamRadius, Math.abs(rounded) * edgeWidth, blend);
        const actual = _offset2.length();
        if (actual > .0001 && actual < radius) {
          _offset2.multiplyScalar(1 + Math.min(.28, .65 * (radius / actual - 1)));
        }
        _p2.copy(point).add(_offset2);
        const falloff = Math.max(0, 1 - along / run);
        _p2.addScaledVector(tangent, outerWeight * along * falloff * falloff);
        const cap = outerWeight * 4 * blend * (1 - blend);
        _p2.x += sign * .035 * cap * (1 - lift);
        _p2.y -= .029 * cap;
        const i = row * (acrossCount + 1) + col;
        if (row === 0) {
          geo.attributes.position.setXYZ(i, x, y, 0);
          geo.attributes.uv.setXY(i, u, torso.attributes.uv.getY(edge));
        } else {
          // Slight inward UV overlap near sleeve root prevents thin transparent slits at the armpit seam.
          const rootOverlap = along < 0.25 ? sign * 0.008 * (1 - along / 0.25) : 0;
          write(geo, i, clamp(_uv2.x - rootOverlap, 0, 1), _uv2.y, _p2.x, _p2.y, 0);
        }
      }
    }
  });
  for (const geometry of [torso, ...sleeves]) {
    geometry.attributes.uv.needsUpdate = true;
    geometry.attributes.position.needsUpdate = true;
  }
}
