import { describe, expect, it } from 'vitest';
import {
  D20_FACES_GEOMETRY,
  d20PoseAt,
  frontMostFaceValue,
  rotateByQuat,
} from '../../src/routes/play/d20-renderer';

describe('d20 3D renderer geometry and motion', () => {
  it('builds a regular icosahedron with 20 faces numbered 1..20 and opposite faces summing to 21', () => {
    expect(D20_FACES_GEOMETRY).toHaveLength(20);
    const values = D20_FACES_GEOMETRY.map((f) => f.value).sort((a, b) => a - b);
    expect(values).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));

    for (const face of D20_FACES_GEOMETRY) {
      const opposite = D20_FACES_GEOMETRY.find(
        (other) =>
          Math.abs(other.center[0] + face.center[0]) < 1e-4 &&
          Math.abs(other.center[1] + face.center[1]) < 1e-4 &&
          Math.abs(other.center[2] + face.center[2]) < 1e-4,
      );
      expect(opposite).toBeDefined();
      expect(face.value + (opposite?.value ?? 0)).toBe(21);
    }
  });

  it('lands flat and upright on every possible rolled face 1..20 for both dice', () => {
    for (const tint of ['purple', 'pink'] as const) {
      for (let value = 1; value <= 20; value += 1) {
        const face = D20_FACES_GEOMETRY.find((f) => f.value === value)!;
        const pose = d20PoseAt(1, value, tint);
        expect(pose.settled).toBe(true);
        expect(frontMostFaceValue(pose.rotation)).toBe(value);

        const normal = rotateByQuat(face.normal, pose.rotation);
        const down = rotateByQuat(face.down, pose.rotation);
        const right = rotateByQuat(face.right, pose.rotation);
        expect(Math.hypot(normal[0], normal[1], normal[2] - 1)).toBeLessThan(1e-9);
        expect(Math.hypot(down[0], down[1] - 1, down[2])).toBeLessThan(1e-9);
        expect(Math.hypot(right[0] - 1, right[1], right[2])).toBeLessThan(1e-9);
      }
    }
  });

  it('starts with the rolled face hidden on the back and glides smoothly onto it at landing', () => {
    for (const tint of ['purple', 'pink'] as const) {
      for (let value = 1; value <= 20; value += 1) {
        const face = D20_FACES_GEOMETRY.find((f) => f.value === value)!;
        const ready = d20PoseAt(0, value, tint);
        expect(rotateByQuat(face.normal, ready.rotation)[2]).toBeLessThan(-0.7);
        expect(frontMostFaceValue(ready.rotation)).not.toBe(value);

        // Smoothly locks onto the rolled face before settling (no last-frame swap).
        for (const u of [0.9, 0.94, 0.98, 1.0]) {
          expect(frontMostFaceValue(d20PoseAt(u, value, tint).rotation)).toBe(value);
        }
      }
    }
  });

  it('travels monotonically across the felt with damped hops and zero angular lolling', () => {
    for (const tint of ['purple', 'pink'] as const) {
      const start = d20PoseAt(0, 12, tint);
      expect(start.height).toBe(0);
      expect(Math.hypot(start.offsetX, start.offsetY)).toBeGreaterThan(0.15);

      let prevTravel = Math.hypot(start.offsetX, start.offsetY);
      let prevForward = 0;
      let prevStepAxis: readonly [number, number, number] | undefined;
      let maxHeight = 0;

      for (let i = 1; i <= 20; i += 1) {
        const u = i / 20;
        const prevPose = d20PoseAt((i - 1) / 20, 12, tint);
        const pose = d20PoseAt(u, 12, tint);
        const travel = Math.hypot(pose.offsetX, pose.offsetY);
        expect(travel).toBeLessThanOrEqual(prevTravel + 1e-12);
        prevTravel = travel;
        maxHeight = Math.max(maxHeight, pose.height);

        // Verify every frame steps in the exact same roll direction (zero angular lolling).
        const [ax, ay, az, aw] = prevPose.rotation;
        const [bx, by, bz, bw] = pose.rotation;
        // delta = b * conj(a)
        const dx = -ax * bw + aw * bx - az * by + ay * bz;
        const dy = -ay * bw + az * bx + aw * by - ax * bz;
        const dz = -az * bw - ay * bx + ax * by + aw * bz;
        const dw = aw * bw + ax * bx + ay * by + az * bz;
        const sign = dw >= 0 ? 1 : -1;
        const mag = Math.hypot(dx, dy, dz);
        if (mag > 1e-6) {
          const axis: readonly [number, number, number] = [
            (dx * sign) / mag,
            (dy * sign) / mag,
            (dz * sign) / mag,
          ];
          if (prevStepAxis !== undefined) {
            const axisDot = axis[0] * prevStepAxis[0] + axis[1] * prevStepAxis[1] + axis[2] * prevStepAxis[2];
            expect(axisDot).toBeGreaterThan(0.9999);
          }
          prevStepAxis = axis;
        }

        // During the final half-turn settle (`u >= 0.45`), quaternion alignment increases monotonically to 1.
        const target = d20PoseAt(1, 12, tint).rotation;
        const dotTarget = Math.abs(
          pose.rotation[0] * target[0] +
            pose.rotation[1] * target[1] +
            pose.rotation[2] * target[2] +
            pose.rotation[3] * target[3],
        );
        if (u >= 0.45) {
          expect(dotTarget).toBeGreaterThanOrEqual(prevForward - 1e-12);
          prevForward = dotTarget;
        }
      }

      const end = d20PoseAt(1, 12, tint);
      expect(maxHeight).toBeGreaterThan(0.7);
      expect(end.offsetX).toBe(0);
      expect(end.offsetY).toBe(0);
      expect(end.height).toBe(0);
    }
  });

  it('starts and rolls both opponent and viewer dice from the same vertical height with symmetric horizontal toss', () => {
    for (let i = 0; i <= 20; i += 1) {
      const u = i / 20;
      const opponent = d20PoseAt(u, 8, 'pink');
      const viewer = d20PoseAt(u, 20, 'purple');
      expect(opponent.offsetY).toBeCloseTo(viewer.offsetY, 12);
      expect(opponent.height).toBeCloseTo(viewer.height, 12);
      expect(opponent.offsetX).toBeCloseTo(-viewer.offsetX, 12);
    }
  });
});
