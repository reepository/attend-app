'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { db } from '@/db';
import {
  attendanceLogsTable,
  auditLogsTable,
  employeeFaceEmbeddingTable,
  employeeShiftsTable,
  employeeTable,
  shiftsTable,
} from '@/db/schema';
import { actionErr, actionOk, type ActionResult } from '@/lib/action-result';
import type { AudioCueType } from '@/lib/audio';
import { verifyTimingSafeToken } from '@/lib/auth';
import { decryptEmbedding } from '@/lib/crypto';
import {
  cosineSimilarity,
  getFaceMinAntispoofScore,
  getFaceMinLivenessScore,
  getFaceModelVersion,
  getFaceSecondBestMargin,
  getFaceSimilarityThreshold,
  matchFace1To1,
  matchFace1ToN,
  normalizeVector,
  verifyMultiFrameEmbeddings,
  type CandidateEmployeeVectors,
} from '@/lib/face';
import { verifyOfficeLocation } from '@/features/attendance/services/geo';
import { calculateOvertime } from '@/lib/overtime';
import { checkRateLimit } from '@/lib/rate-limit';
import { getCurrentAdmin, getRequestClientIp } from '@/lib/session';
import { getEffectiveOfficeSettings } from '@/lib/settings';
import {
  getEmployeeCurrentStatus,
  localDateTimeToUtc,
  resolveAllowOffsite,
  resolveAndRecordPunch,
} from '@/lib/shifts';

const PUNCH_WINDOW_MS = 60 * 1000;

const getMaxPunchAttempts = () =>
  parseInt(process.env.PUNCH_MAX_ATTEMPTS_PER_MINUTE ?? '20', 10);

const mapPunchOutcomeToCue = (
  action: 'CLOCK_IN' | 'CLOCK_OUT' | 'DEBOUNCED' | 'NO_ACTIVE_SHIFT',
  punctuality?: 'ON_TIME' | 'LATE' | 'EARLY'
): AudioCueType => {
  if (action === 'DEBOUNCED') return 'DEBOUNCED';
  if (action === 'NO_ACTIVE_SHIFT') return 'NO_ACTIVE_SHIFT';
  if (action === 'CLOCK_OUT') return 'CLOCK_OUT';
  if (punctuality === 'LATE') return 'CLOCK_IN_LATE';
  return 'CLOCK_IN_ON_TIME';
};

const punchSchema = z.object({
  mode: z.enum(['KIOSK', 'PERSONAL']),
  token: z.string().min(1),
  vectors: z.array(z.array(z.number().finite()).min(64).max(2048)).min(2).max(5),
  liveness: z.object({
    realScore: z.number().min(0).max(1),
    liveScore: z.number().min(0).max(1),
    frameCount: z.number().int().min(2).max(20),
    captureDurationMs: z.number().min(800).max(15000),
    motionDelta: z.number().min(0),
  }),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  accuracyMeters: z.number().min(0).max(100000).nullable().optional(),
});

export interface PunchActionResponse {
  ok: boolean;
  cueType: AudioCueType;
  message: string;
  distanceMeters?: number | null;
  employeeName?: string;
  action?: 'CLOCK_IN' | 'CLOCK_OUT' | 'DEBOUNCED' | 'NO_ACTIVE_SHIFT';
  shiftName?: string;
  timestamp?: string;
}

export async function submitAttendancePunch(
  input: z.input<typeof punchSchema>
): Promise<ActionResult<PunchActionResponse>> {
  const parsed = punchSchema.safeParse(input);
  if (!parsed.success) {
    return actionErr('BAD_REQUEST', parsed.error.issues[0]?.message ?? 'Invalid punch payload.');
  }

  const data = parsed.data;
  const clientIp = await getRequestClientIp();
  const rate = checkRateLimit(
    `punch:${data.mode}:${clientIp || 'unknown'}`,
    getMaxPunchAttempts(),
    PUNCH_WINDOW_MS
  );

  if (!rate.allowed) {
    return actionErr(
      'TOO_MANY_REQUESTS',
      `Too many scan attempts. Please wait ${rate.retryAfterSeconds}s.`
    );
  }

  const settings = await getEffectiveOfficeSettings();
  const modelVersion = getFaceModelVersion();
  const storeExactCoords = (process.env.STORE_EXACT_COORDINATES ?? 'false') === 'true';

  // Strict server-side anti-spoofing, liveness, and multi-frame consistency checks
  const minAntispoof = settings.minAntispoofScore ?? getFaceMinAntispoofScore();
  const minLiveness = getFaceMinLivenessScore();
  const HARD_SPOOF_FLOOR = 0.3;

  const isObviousSpoof = data.liveness.realScore < HARD_SPOOF_FLOOR;
  const isBelowAntispoof = data.liveness.realScore < minAntispoof;
  const isBelowLiveness =
    data.liveness.liveScore < minLiveness || data.liveness.motionDelta < 0.0005;

  if (isObviousSpoof || (settings.spoofPolicy === 'STRICT_BLOCK' && isBelowAntispoof)) {
    return actionOk({
      ok: false,
      cueType: 'LIVENESS_FAILED',
      message:
        'Anti-spoofing check failed. Please use your live face — photos and screens are not accepted.',
    });
  }

  if (settings.spoofPolicy === 'STRICT_BLOCK' && isBelowLiveness) {
    return actionOk({
      ok: false,
      cueType: 'LIVENESS_FAILED',
      message: 'Liveness check failed. Look directly at the camera with natural movement.',
    });
  }

  const flagForSpoofReview =
    settings.spoofPolicy === 'ALLOW_AND_FLAG' && (isBelowAntispoof || isBelowLiveness);

  const multiFrame = verifyMultiFrameEmbeddings(data.vectors);
  if (!multiFrame.valid) {
    return actionOk({
      ok: false,
      cueType: 'LIVENESS_FAILED',
      message:
        multiFrame.reason === 'FROZEN_FRAMES'
          ? 'Static or frozen image detected. Please present a live face to the camera.'
          : 'Face changed during verification. Please hold steady and try again.',
    });
  }

  const liveVector = multiFrame.averageVector;
  const perFrameFloor = Math.max(0.5, getFaceSimilarityThreshold() - 0.05);

  if (data.mode === 'PERSONAL') {
    const [employee] = await db
      .select({
        id: employeeTable.id,
        name: employeeTable.name,
        allowOffsite: employeeTable.allowOffsite,
        isActive: employeeTable.isActive,
      })
      .from(employeeTable)
      .where(eq(employeeTable.personalToken, data.token))
      .limit(1);

    if (!employee || !employee.isActive) {
      return actionErr('UNAUTHORIZED', 'Invalid or deactivated personal check-in link.');
    }

    const currentStatus = await getEmployeeCurrentStatus(employee.id);
    const effectiveAllowOffsite = resolveAllowOffsite(
      employee.allowOffsite,
      currentStatus.locationOverride
    );

    const geo = verifyOfficeLocation({
      latitude: data.latitude,
      longitude: data.longitude,
      accuracyMeters: data.accuracyMeters,
      clientIp,
      allowOffsite: effectiveAllowOffsite,
      settings,
    });

    if (!geo.allowed) {
      return actionOk({
        ok: false,
        cueType: (geo.code === 'OUTSIDE_RADIUS' ? 'GEOFENCE_FAIL' : 'GPS_ERROR') as AudioCueType,
        message: geo.message,
        distanceMeters: geo.distanceMeters,
      });
    }

    const enrolledRows = await db
      .select()
      .from(employeeFaceEmbeddingTable)
      .where(eq(employeeFaceEmbeddingTable.employeeId, employee.id));

    const compatibleVectors = enrolledRows
      .filter((r) => r.modelVersion === modelVersion)
      .map((r) =>
        decryptEmbedding({
          ciphertext: r.embeddingCiphertext,
          iv: r.encryptionIv,
          tag: r.encryptionTag,
        })
      );

    if (compatibleVectors.length === 0) {
      return actionOk({
        ok: false,
        cueType: 'FACE_NOT_RECOGNIZED',
        message: 'Face is not enrolled yet. Please contact an admin.',
        distanceMeters: geo.distanceMeters,
      });
    }

    const match = matchFace1To1(liveVector, compatibleVectors);
    const allFramesMatch =
      match.matched &&
      multiFrame.normalizedVectors.every(
        (vec) => matchFace1To1(vec, compatibleVectors, perFrameFloor).matched
      );
    if (!allFramesMatch) {
      return actionOk({
        ok: false,
        cueType: 'FACE_NOT_RECOGNIZED',
        message: 'Face not recognized. Please look directly at the camera and retry.',
        distanceMeters: geo.distanceMeters,
      });
    }

    const punch = await resolveAndRecordPunch({
      employeeId: employee.id,
      punchSource: 'FACE_PERSONAL',
      matchConfidence: match.bestScore,
      antispoofScore: data.liveness.realScore,
      livenessScore: data.liveness.liveScore,
      flagForSpoofReview,
      latitude: storeExactCoords ? data.latitude : null,
      longitude: storeExactCoords ? data.longitude : null,
      distanceMeters: geo.distanceMeters,
    });

    return actionOk({
      ok: punch.ok,
      action: punch.action,
      message: punch.message,
      shiftName: punch.shiftName,
      timestamp: punch.timestamp ? punch.timestamp.toISOString() : undefined,
      employeeName: employee.name,
      distanceMeters: geo.distanceMeters,
      cueType: mapPunchOutcomeToCue(punch.action, punch.punctuality),
    });
  }

  // KIOSK MODE (1:N)
  const expectedKioskToken = process.env.KIOSK_ACCESS_TOKEN ?? '';
  if (!expectedKioskToken || !verifyTimingSafeToken(data.token, expectedKioskToken)) {
    return actionErr('UNAUTHORIZED', 'Invalid kiosk access token.');
  }

  const geo = verifyOfficeLocation({
    latitude: data.latitude,
    longitude: data.longitude,
    accuracyMeters: data.accuracyMeters,
    clientIp,
    allowOffsite: false,
    settings,
  });

  if (!geo.allowed) {
    return actionOk({
      ok: false,
      cueType: (geo.code === 'OUTSIDE_RADIUS' ? 'GEOFENCE_FAIL' : 'GPS_ERROR') as AudioCueType,
      message: geo.message,
      distanceMeters: geo.distanceMeters,
    });
  }

  const rows = await db
    .select({
      employeeId: employeeTable.id,
      employeeName: employeeTable.name,
      allowOffsite: employeeTable.allowOffsite,
      embeddingCiphertext: employeeFaceEmbeddingTable.embeddingCiphertext,
      encryptionIv: employeeFaceEmbeddingTable.encryptionIv,
      encryptionTag: employeeFaceEmbeddingTable.encryptionTag,
      modelVersion: employeeFaceEmbeddingTable.modelVersion,
    })
    .from(employeeFaceEmbeddingTable)
    .innerJoin(employeeTable, eq(employeeFaceEmbeddingTable.employeeId, employeeTable.id))
    .where(eq(employeeTable.isActive, true));

  const grouped = new Map<number, { name: string; allowOffsite: boolean; vectors: number[][] }>();

  for (const row of rows) {
    if (row.modelVersion !== modelVersion) continue;
    const vec = decryptEmbedding({
      ciphertext: row.embeddingCiphertext,
      iv: row.encryptionIv,
      tag: row.encryptionTag,
    });

    const entry = grouped.get(row.employeeId) ?? {
      name: row.employeeName,
      allowOffsite: row.allowOffsite,
      vectors: [],
    };
    entry.vectors.push(vec);
    grouped.set(row.employeeId, entry);
  }

  const candidates: CandidateEmployeeVectors[] = Array.from(grouped.entries()).map(
    ([employeeId, d]) => ({ employeeId, vectors: d.vectors })
  );

  const match = matchFace1ToN(liveVector, candidates);

  if (!match.matched || match.employeeId === null) {
    const isAmbiguous = match.reason === 'AMBIGUOUS_MARGIN';
    return actionOk({
      ok: false,
      cueType: isAmbiguous ? 'AMBIGUOUS_FACE' : 'FACE_NOT_RECOGNIZED',
      message: isAmbiguous
        ? 'Ambiguous match. Please step forward alone and look at the camera.'
        : 'Face not recognized. Please look directly at the camera and try again.',
      distanceMeters: geo.distanceMeters,
    });
  }

  const empData = grouped.get(match.employeeId)!;
  const allFramesMatchEmp = multiFrame.normalizedVectors.every(
    (vec) => matchFace1To1(vec, empData.vectors, perFrameFloor).matched
  );
  if (!allFramesMatchEmp) {
    return actionOk({
      ok: false,
      cueType: 'FACE_NOT_RECOGNIZED',
      message: 'Verification was inconsistent across frames. Please hold steady and try again.',
      distanceMeters: geo.distanceMeters,
    });
  }
  const punch = await resolveAndRecordPunch({
    employeeId: match.employeeId,
    punchSource: 'FACE_KIOSK',
    matchConfidence: match.bestScore,
    antispoofScore: data.liveness.realScore,
    livenessScore: data.liveness.liveScore,
    flagForSpoofReview,
    latitude: storeExactCoords ? data.latitude : null,
    longitude: storeExactCoords ? data.longitude : null,
    distanceMeters: geo.distanceMeters,
  });

  return actionOk({
    ok: punch.ok,
    action: punch.action,
    message: punch.message,
    shiftName: punch.shiftName,
    timestamp: punch.timestamp ? punch.timestamp.toISOString() : undefined,
    employeeName: empData.name,
    distanceMeters: geo.distanceMeters,
    cueType: mapPunchOutcomeToCue(punch.action, punch.punctuality),
  });
}

const reviewOvertimeSchema = z.object({
  logId: z.coerce.number().int().positive(),
  decision: z.enum(['APPROVED', 'REJECTED']),
  approvedMinutes: z.coerce.number().int().min(0).max(720).optional(),
});

export async function reviewOvertime(
  formData: FormData
): Promise<ActionResult<{ success: true }>> {
  const admin = await getCurrentAdmin();
  if (!admin) return actionErr('UNAUTHORIZED', 'Admin session required.');

  const rawApproved = formData.get('approvedMinutes');
  const parsed = reviewOvertimeSchema.safeParse({
    logId: formData.get('logId'),
    decision: formData.get('decision'),
    approvedMinutes: rawApproved ? rawApproved : undefined,
  });

  if (!parsed.success) {
    return actionErr('BAD_REQUEST', parsed.error.issues[0]?.message ?? 'Invalid input.');
  }

  const [log] = await db
    .select()
    .from(attendanceLogsTable)
    .where(eq(attendanceLogsTable.id, parsed.data.logId))
    .limit(1);

  if (!log) return actionErr('NOT_FOUND', 'Attendance log not found.');

  const finalApprovedMinutes =
    parsed.data.decision === 'APPROVED'
      ? (parsed.data.approvedMinutes ?? log.rawOvertimeMinutes ?? 0)
      : 0;

  await db
    .update(attendanceLogsTable)
    .set({
      overtimeStatus: parsed.data.decision,
      approvedOvertimeMinutes: finalApprovedMinutes,
      updatedAt: new Date(),
    })
    .where(eq(attendanceLogsTable.id, log.id));

  await db.insert(auditLogsTable).values({
    actorAdminId: admin.id,
    action: 'OVERRIDE_ATTENDANCE',
    targetType: 'attendance_log',
    targetId: String(log.id),
    metadata: {
      type: 'OVERTIME_REVIEW',
      decision: parsed.data.decision,
      approvedOvertimeMinutes: finalApprovedMinutes,
    },
  });

  revalidatePath('/admin/logs');
  return actionOk({ success: true });
}

const overrideLogSchema = z.object({
  employeeShiftId: z.coerce.number().int().positive(),
  status: z.enum(['CLOCKED_IN', 'CLOCKED_OUT', 'MISSING_CLOCK_OUT', 'EXCUSED']),
  clockInTime: z
    .string()
    .nullish()
    .transform((v) => (v && v.trim() ? v.trim() : null)),
  clockOutTime: z
    .string()
    .nullish()
    .transform((v) => (v && v.trim() ? v.trim() : null)),
  adminNote: z.string().trim().min(2, 'Please provide a brief reason for this override.'),
});

export async function overrideAttendanceLog(
  formData: FormData
): Promise<ActionResult<{ success: true }>> {
  const admin = await getCurrentAdmin();
  if (!admin) return actionErr('UNAUTHORIZED', 'Admin session required.');

  const parsed = overrideLogSchema.safeParse({
    employeeShiftId: formData.get('employeeShiftId'),
    status: formData.get('status'),
    clockInTime: formData.get('clockInTime'),
    clockOutTime: formData.get('clockOutTime'),
    adminNote: formData.get('adminNote'),
  });

  if (!parsed.success) {
    return actionErr('BAD_REQUEST', parsed.error.issues[0]?.message ?? 'Invalid input.');
  }

  const input = parsed.data;
  const [assignmentRow] = await db
    .select({
      assignment: employeeShiftsTable,
      shift: shiftsTable,
    })
    .from(employeeShiftsTable)
    .innerJoin(shiftsTable, eq(employeeShiftsTable.shiftId, shiftsTable.id))
    .where(eq(employeeShiftsTable.id, input.employeeShiftId))
    .limit(1);

  if (!assignmentRow) return actionErr('NOT_FOUND', 'Assigned shift not found.');

  const { assignment, shift } = assignmentRow;
  const clockInAt = input.clockInTime
    ? localDateTimeToUtc(assignment.shiftDate, input.clockInTime)
    : assignment.startAtUTC;

  let clockOutAt: Date | null = null;
  if (input.clockOutTime) {
    clockOutAt = localDateTimeToUtc(assignment.shiftDate, input.clockOutTime);
    if (clockOutAt.getTime() <= clockInAt.getTime()) {
      clockOutAt = new Date(clockOutAt.getTime() + 24 * 60 * 60 * 1000);
    }
  } else if (input.status === 'CLOCKED_OUT') {
    clockOutAt = assignment.endAtUTC;
  }

  let regularMinutes = 0;
  let rawOvertimeMinutes = 0;
  let approvedOvertimeMinutes = 0;
  let overtimeStatus: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED' = 'NONE';

  if (input.status === 'CLOCKED_OUT' && clockOutAt) {
    const ot = calculateOvertime({
      clockInAt,
      clockOutAt,
      scheduledStartUTC: assignment.startAtUTC,
      scheduledEndUTC: assignment.endAtUTC,
      allowOvertime: assignment.allowOvertime,
      maxOvertimeMinutes: assignment.maxOvertimeMinutes,
    });
    regularMinutes = ot.regularMinutes;
    rawOvertimeMinutes = ot.rawOvertimeMinutes;
    approvedOvertimeMinutes = ot.approvedOvertimeMinutes;
    overtimeStatus = ot.overtimeStatus;
  }

  const diffMinutes = Math.floor(
    (clockInAt.getTime() - assignment.startAtUTC.getTime()) / 60000
  );
  const graceMinutes = shift.graceLateMinutes ?? 5;
  const punctuality: 'ON_TIME' | 'LATE' | 'EARLY' =
    diffMinutes < -15 ? 'EARLY' : diffMinutes > graceMinutes ? 'LATE' : 'ON_TIME';
  const lateMinutes = punctuality === 'LATE' ? diffMinutes : 0;

  const [existingLog] = await db
    .select({ id: attendanceLogsTable.id })
    .from(attendanceLogsTable)
    .where(eq(attendanceLogsTable.employeeShiftId, assignment.id))
    .limit(1);

  const now = new Date();
  let logId: number;

  if (existingLog) {
    await db
      .update(attendanceLogsTable)
      .set({
        clockInAt: input.status === 'EXCUSED' ? null : clockInAt,
        clockOutAt,
        status: input.status,
        punctuality,
        lateMinutes,
        regularMinutes,
        rawOvertimeMinutes,
        approvedOvertimeMinutes,
        overtimeStatus,
        punchSource: 'ADMIN_MANUAL',
        adminNote: input.adminNote,
        updatedAt: now,
      })
      .where(eq(attendanceLogsTable.id, existingLog.id));
    logId = existingLog.id;
  } else {
    const [inserted] = await db
      .insert(attendanceLogsTable)
      .values({
        employeeId: assignment.employeeId,
        employeeShiftId: assignment.id,
        scheduledStartUTC: assignment.startAtUTC,
        scheduledEndUTC: assignment.endAtUTC,
        clockInAt: input.status === 'EXCUSED' ? null : clockInAt,
        clockOutAt,
        status: input.status,
        punctuality,
        lateMinutes,
        regularMinutes,
        rawOvertimeMinutes,
        approvedOvertimeMinutes,
        overtimeStatus,
        punchSource: 'ADMIN_MANUAL',
        adminNote: input.adminNote,
      })
      .returning({ id: attendanceLogsTable.id });
    logId = inserted.id;
  }

  await db.insert(auditLogsTable).values({
    actorAdminId: admin.id,
    action: 'OVERRIDE_ATTENDANCE',
    targetType: 'attendance_log',
    targetId: String(logId),
    metadata: {
      employeeShiftId: assignment.id,
      status: input.status,
      adminNote: input.adminNote,
    },
  });

  revalidatePath('/admin/logs');
  revalidatePath('/admin');
  return actionOk({ success: true });
}

const testFaceSchema = z.object({
  vector: z.array(z.number().finite()).min(64).max(2048),
  realScore: z.number().min(0).max(1),
  liveScore: z.number().min(0).max(1),
});

export interface FaceTestCandidateScore {
  employeeId: number;
  employeeCode: string;
  name: string;
  bestScore: number;
  sampleCount: number;
}

export interface FaceTestResult {
  wouldPassKiosk: boolean;
  verdict: string;
  blockReason:
    | 'NONE'
    | 'ANTISPOOF_FAILED'
    | 'LIVENESS_FAILED'
    | 'NO_ENROLLED_FACES'
    | 'BELOW_THRESHOLD'
    | 'AMBIGUOUS_MARGIN';
  matchedEmployee: {
    id: number;
    employeeCode: string;
    name: string;
    score: number;
  } | null;
  topCandidates: FaceTestCandidateScore[];
  thresholds: {
    similarity: number;
    margin: number;
    minAntispoof: number;
    minLiveness: number;
  };
  metrics: {
    realScore: number;
    liveScore: number;
    bestScore: number;
    secondBestScore: number;
    marginDelta: number | null;
    serverLatencyMs: number;
    enrolledEmployeeCount: number;
    totalEmbeddingsCount: number;
  };
}

/**
 * Admin-only dry-run face recognition & anti-spoofing diagnostic.
 * Never writes to attendance_logs or audit_logs.
 */
export async function testFaceRecognition(
  input: z.input<typeof testFaceSchema>
): Promise<ActionResult<FaceTestResult>> {
  const admin = await getCurrentAdmin();
  if (!admin) return actionErr('UNAUTHORIZED', 'Admin session required.');

  const parsed = testFaceSchema.safeParse(input);
  if (!parsed.success) {
    return actionErr('BAD_REQUEST', parsed.error.issues[0]?.message ?? 'Invalid face test input.');
  }

  const startedAt = performance.now();
  const settings = await getEffectiveOfficeSettings();
  const modelVersion = getFaceModelVersion();
  const threshold = getFaceSimilarityThreshold();
  const margin = getFaceSecondBestMargin();
  const minAntispoof = settings.minAntispoofScore ?? getFaceMinAntispoofScore();
  const minLiveness = getFaceMinLivenessScore();

  const liveVector = normalizeVector(parsed.data.vector);

  const rows = await db
    .select({
      employeeId: employeeTable.id,
      employeeCode: employeeTable.employeeCode,
      employeeName: employeeTable.name,
      embeddingCiphertext: employeeFaceEmbeddingTable.embeddingCiphertext,
      encryptionIv: employeeFaceEmbeddingTable.encryptionIv,
      encryptionTag: employeeFaceEmbeddingTable.encryptionTag,
      modelVersion: employeeFaceEmbeddingTable.modelVersion,
    })
    .from(employeeFaceEmbeddingTable)
    .innerJoin(employeeTable, eq(employeeFaceEmbeddingTable.employeeId, employeeTable.id))
    .where(eq(employeeTable.isActive, true));

  const grouped = new Map<
    number,
    { employeeCode: string; name: string; vectors: number[][] }
  >();
  let totalEmbeddingsCount = 0;

  for (const row of rows) {
    if (row.modelVersion !== modelVersion) continue;
    const vec = decryptEmbedding({
      ciphertext: row.embeddingCiphertext,
      iv: row.encryptionIv,
      tag: row.encryptionTag,
    });
    totalEmbeddingsCount += 1;

    const entry = grouped.get(row.employeeId) ?? {
      employeeCode: row.employeeCode,
      name: row.employeeName,
      vectors: [],
    };
    entry.vectors.push(vec);
    grouped.set(row.employeeId, entry);
  }

  const candidateScores: FaceTestCandidateScore[] = Array.from(grouped.entries())
    .map(([employeeId, entry]) => {
      let bestScore = -1;
      for (const vec of entry.vectors) {
        const sim = cosineSimilarity(liveVector, vec);
        if (sim > bestScore) bestScore = sim;
      }
      return {
        employeeId,
        employeeCode: entry.employeeCode,
        name: entry.name,
        bestScore,
        sampleCount: entry.vectors.length,
      };
    })
    .sort((a, b) => b.bestScore - a.bestScore);

  const best = candidateScores[0] ?? null;
  const second = candidateScores[1] ?? null;
  const bestScore = best?.bestScore ?? -1;
  const secondBestScore = second?.bestScore ?? -1;
  const marginDelta = best && second ? bestScore - secondBestScore : null;

  let blockReason: FaceTestResult['blockReason'] = 'NONE';
  let verdict = 'Would pass kiosk check-in';
  let matchedEmployee: FaceTestResult['matchedEmployee'] = null;

  if (parsed.data.realScore < minAntispoof) {
    blockReason = 'ANTISPOOF_FAILED';
    verdict = `Blocked: Anti-spoof (${Math.round(parsed.data.realScore * 100)}%) below ${Math.round(minAntispoof * 100)}%`;
  } else if (parsed.data.liveScore < minLiveness) {
    blockReason = 'LIVENESS_FAILED';
    verdict = `Blocked: Liveness (${Math.round(parsed.data.liveScore * 100)}%) below ${Math.round(minLiveness * 100)}%`;
  } else if (!best) {
    blockReason = 'NO_ENROLLED_FACES';
    verdict = 'No enrolled active employees found';
  } else if (bestScore < threshold) {
    blockReason = 'BELOW_THRESHOLD';
    verdict = `Blocked: Best similarity (${Math.round(bestScore * 100)}%) below ${Math.round(threshold * 100)}%`;
  } else if (marginDelta !== null && marginDelta < margin) {
    blockReason = 'AMBIGUOUS_MARGIN';
    verdict = `Blocked: Ambiguous margin (${Math.round(marginDelta * 100)}% < ${Math.round(margin * 100)}%)`;
  } else {
    matchedEmployee = {
      id: best.employeeId,
      employeeCode: best.employeeCode,
      name: best.name,
      score: best.bestScore,
    };
    verdict = `Matched ${best.name} (${Math.round(best.bestScore * 100)}%)`;
  }

  const serverLatencyMs = Math.round(performance.now() - startedAt);

  return actionOk({
    wouldPassKiosk: blockReason === 'NONE',
    verdict,
    blockReason,
    matchedEmployee,
    topCandidates: candidateScores.slice(0, 5),
    thresholds: {
      similarity: threshold,
      margin,
      minAntispoof,
      minLiveness,
    },
    metrics: {
      realScore: parsed.data.realScore,
      liveScore: parsed.data.liveScore,
      bestScore,
      secondBestScore,
      marginDelta,
      serverLatencyMs,
      enrolledEmployeeCount: grouped.size,
      totalEmbeddingsCount,
    },
  });
}

const reviewSpoofSchema = z.object({
  logId: z.coerce.number().int().positive(),
  decision: z.enum(['APPROVED', 'REJECTED']),
});

export async function reviewSpoofFlag(
  logId: number,
  decision: 'APPROVED' | 'REJECTED'
): Promise<ActionResult<{ success: true }>> {
  const admin = await getCurrentAdmin();
  if (!admin) return actionErr('UNAUTHORIZED', 'Admin session required.');

  const parsed = reviewSpoofSchema.safeParse({ logId, decision });
  if (!parsed.success) {
    return actionErr('BAD_REQUEST', parsed.error.issues[0]?.message ?? 'Invalid spoof review.');
  }

  const [existing] = await db
    .select({ id: attendanceLogsTable.id })
    .from(attendanceLogsTable)
    .where(eq(attendanceLogsTable.id, parsed.data.logId))
    .limit(1);

  if (!existing) {
    return actionErr('NOT_FOUND', 'Attendance log not found.');
  }

  await db
    .update(attendanceLogsTable)
    .set({
      spoofReviewStatus: parsed.data.decision,
      updatedAt: new Date(),
    })
    .where(eq(attendanceLogsTable.id, existing.id));

  await db.insert(auditLogsTable).values({
    actorAdminId: admin.id,
    action: 'OVERRIDE_ATTENDANCE',
    targetType: 'attendance_log',
    targetId: String(existing.id),
    metadata: {
      type: 'SPOOF_REVIEW',
      decision: parsed.data.decision,
    },
  });

  revalidatePath('/admin/logs');
  revalidatePath('/admin');
  return actionOk({ success: true });
}
