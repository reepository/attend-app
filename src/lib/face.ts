/**
 * L2-normalizes a numeric embedding vector so its magnitude equals 1.
 */
export const normalizeVector = (vector: number[]): number[] => {
  let sumSq = 0;
  for (let i = 0; i < vector.length; i++) {
    sumSq += vector[i] * vector[i];
  }
  const norm = Math.sqrt(sumSq);
  if (norm === 0 || !Number.isFinite(norm)) {
    throw new Error('Cannot normalize a zero-magnitude embedding vector');
  }
  return vector.map((v) => v / norm);
};

/**
 * Computes cosine similarity between two equal-length vectors in [-1, 1].
 */
export const cosineSimilarity = (a: number[], b: number[]): number => {
  if (a.length !== b.length || a.length === 0) {
    return -1;
  }

  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }

  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0 || !Number.isFinite(denom)) return -1;
  return dot / denom;
};

export const getFaceSimilarityThreshold = (): number =>
  parseFloat(process.env.FACE_SIMILARITY_THRESHOLD ?? '0.65');

export const getFaceSecondBestMargin = (): number =>
  parseFloat(process.env.FACE_SECOND_BEST_MARGIN ?? '0.08');

export const getFaceModelVersion = (): string =>
  process.env.FACE_MODEL_VERSION ?? 'human-v1';

export const getFaceMinAntispoofScore = (): number =>
  parseFloat(process.env.FACE_MIN_ANTISPOOF_SCORE ?? '0.65');

export const getFaceMinLivenessScore = (): number =>
  parseFloat(process.env.FACE_MIN_LIVENESS_SCORE ?? '0.55');

export interface MultiFrameVerificationResult {
  valid: boolean;
  reason: 'VALID' | 'TOO_FEW_FRAMES' | 'FROZEN_FRAMES' | 'INCONSISTENT_FRAMES';
  averageVector: number[];
  normalizedVectors: number[][];
}

/**
 * Validates multiple embeddings captured across a short liveness window:
 * 1. Rejects identical/frozen frames (static image or virtual camera injection).
 * 2. Rejects inconsistent frames (face swap or person change mid-capture).
 * 3. Returns the L2-normalized average embedding for higher matching accuracy.
 */
export const verifyMultiFrameEmbeddings = (
  vectors: number[][],
  options: {
    minConsistency?: number;
    maxIdenticalSimilarity?: number;
  } = {}
): MultiFrameVerificationResult => {
  const minConsistency = options.minConsistency ?? 0.75;
  const maxIdenticalSimilarity = options.maxIdenticalSimilarity ?? 0.999999;

  if (vectors.length < 2) {
    return {
      valid: false,
      reason: 'TOO_FEW_FRAMES',
      averageVector: [],
      normalizedVectors: [],
    };
  }

  const normalizedVectors = vectors.map((v) => normalizeVector(v));
  const dim = normalizedVectors[0].length;

  for (let i = 1; i < normalizedVectors.length; i += 1) {
    if (normalizedVectors[i].length !== dim) {
      return {
        valid: false,
        reason: 'INCONSISTENT_FRAMES',
        averageVector: [],
        normalizedVectors: [],
      };
    }

    const pairSim = cosineSimilarity(normalizedVectors[i - 1], normalizedVectors[i]);
    if (pairSim >= maxIdenticalSimilarity) {
      return {
        valid: false,
        reason: 'FROZEN_FRAMES',
        averageVector: [],
        normalizedVectors: [],
      };
    }

    const firstSim = cosineSimilarity(normalizedVectors[0], normalizedVectors[i]);
    if (firstSim < minConsistency) {
      return {
        valid: false,
        reason: 'INCONSISTENT_FRAMES',
        averageVector: [],
        normalizedVectors: [],
      };
    }
  }

  const sum = new Array<number>(dim).fill(0);
  for (const vec of normalizedVectors) {
    for (let j = 0; j < dim; j += 1) {
      sum[j] += vec[j];
    }
  }

  const averageVector = normalizeVector(sum.map((v) => v / normalizedVectors.length));

  return {
    valid: true,
    reason: 'VALID',
    averageVector,
    normalizedVectors,
  };
};

export interface OneToOneMatchResult {
  matched: boolean;
  bestScore: number;
}

/**
 * 1:1 Face Verification (Personal Check-In Link):
 * Compares the live face vector against one employee's enrolled embeddings.
 */
export const matchFace1To1 = (
  liveVector: number[],
  enrolledVectors: number[][],
  threshold: number = getFaceSimilarityThreshold()
): OneToOneMatchResult => {
  if (enrolledVectors.length === 0) {
    return { matched: false, bestScore: -1 };
  }

  let bestScore = -1;
  for (const enrolled of enrolledVectors) {
    const score = cosineSimilarity(liveVector, enrolled);
    if (score > bestScore) {
      bestScore = score;
    }
  }

  return {
    matched: bestScore >= threshold,
    bestScore,
  };
};

export interface CandidateEmployeeVectors {
  employeeId: number;
  vectors: number[][];
}

export interface OneToNMatchResult {
  matched: boolean;
  employeeId: number | null;
  bestScore: number;
  secondBestScore: number;
  reason: 'MATCHED' | 'NO_CANDIDATES' | 'BELOW_THRESHOLD' | 'AMBIGUOUS_MARGIN';
}

/**
 * 1:N Face Identification (Shared Kiosk):
 * Enforces both:
 * 1. Threshold Rule: bestScore >= threshold
 * 2. Margin Rule (Collision Guard): bestScore - secondBestScore >= margin
 */
export const matchFace1ToN = (
  liveVector: number[],
  candidates: CandidateEmployeeVectors[],
  threshold: number = getFaceSimilarityThreshold(),
  margin: number = getFaceSecondBestMargin()
): OneToNMatchResult => {
  if (candidates.length === 0) {
    return {
      matched: false,
      employeeId: null,
      bestScore: -1,
      secondBestScore: -1,
      reason: 'NO_CANDIDATES',
    };
  }

  let bestEmployeeId: number | null = null;
  let bestScore = -1;
  let secondBestScore = -1;

  for (const candidate of candidates) {
    let empBest = -1;
    for (const vec of candidate.vectors) {
      const score = cosineSimilarity(liveVector, vec);
      if (score > empBest) empBest = score;
    }

    if (empBest > bestScore) {
      secondBestScore = bestScore;
      bestScore = empBest;
      bestEmployeeId = candidate.employeeId;
    } else if (empBest > secondBestScore) {
      secondBestScore = empBest;
    }
  }

  if (bestScore < threshold || bestEmployeeId === null) {
    return {
      matched: false,
      employeeId: null,
      bestScore,
      secondBestScore,
      reason: 'BELOW_THRESHOLD',
    };
  }

  if (candidates.length > 1 && bestScore - secondBestScore < margin) {
    return {
      matched: false,
      employeeId: null,
      bestScore,
      secondBestScore,
      reason: 'AMBIGUOUS_MARGIN',
    };
  }

  return {
    matched: true,
    employeeId: bestEmployeeId,
    bestScore,
    secondBestScore,
    reason: 'MATCHED',
  };
};

