import { describe, expect, it } from 'vitest';
import {
  cosineSimilarity,
  matchFace1To1,
  matchFace1ToN,
  normalizeVector,
  verifyMultiFrameEmbeddings,
} from '@/lib/face';

describe('Face Vector Normalization & Matching', () => {
  it('L2-normalizes a vector to unit length', () => {
    const norm = normalizeVector([3, 4]);
    expect(norm[0]).toBeCloseTo(0.6, 5);
    expect(norm[1]).toBeCloseTo(0.8, 5);
  });

  it('computes cosine similarity accurately', () => {
    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1, 5);
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0, 5);
  });

  it('matches 1:1 when similarity meets threshold', () => {
    const live = normalizeVector([1, 0.1, 0]);
    const enrolled = [normalizeVector([1, 0, 0])];

    const res = matchFace1To1(live, enrolled, 0.65);
    expect(res.matched).toBe(true);
    expect(res.bestScore).toBeGreaterThan(0.95);
  });

  it('enforces second-best margin collision guard in 1:N mode', () => {
    const live = normalizeVector([1, 1, 0]);
    const candidates = [
      { employeeId: 1, vectors: [normalizeVector([1, 0.95, 0])] },
      { employeeId: 2, vectors: [normalizeVector([0.95, 1, 0])] },
    ];

    const res = matchFace1ToN(live, candidates, 0.65, 0.08);
    expect(res.matched).toBe(false);
    expect(res.reason).toBe('AMBIGUOUS_MARGIN');
  });

  it('succeeds in 1:N mode when best match clears both threshold and margin', () => {
    const live = normalizeVector([1, 0, 0]);
    const candidates = [
      { employeeId: 10, vectors: [normalizeVector([0.99, 0.05, 0])] },
      { employeeId: 20, vectors: [normalizeVector([0.2, 0.98, 0])] },
    ];

    const res = matchFace1ToN(live, candidates, 0.65, 0.08);
    expect(res.matched).toBe(true);
    expect(res.employeeId).toBe(10);
    expect(res.reason).toBe('MATCHED');
  });

  it('accepts consistent multi-frame live embeddings with natural variance', () => {
    const res = verifyMultiFrameEmbeddings([
      [1, 0.05, 0.02],
      [1, 0.08, 0.01],
      [1, 0.04, 0.03],
    ]);
    expect(res.valid).toBe(true);
    expect(res.reason).toBe('VALID');
    expect(res.averageVector).toHaveLength(3);
  });

  it('rejects identical frozen frames in multi-frame verification', () => {
    const res = verifyMultiFrameEmbeddings([
      [1, 0.1, 0.2],
      [1, 0.1, 0.2],
    ]);
    expect(res.valid).toBe(false);
    expect(res.reason).toBe('FROZEN_FRAMES');
  });

  it('rejects inconsistent face-swapped frames in multi-frame verification', () => {
    const res = verifyMultiFrameEmbeddings([
      [1, 0, 0],
      [0, 1, 0],
    ]);
    expect(res.valid).toBe(false);
    expect(res.reason).toBe('INCONSISTENT_FRAMES');
  });
});

