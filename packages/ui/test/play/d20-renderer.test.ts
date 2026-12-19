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
});
