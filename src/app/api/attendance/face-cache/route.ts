import { NextResponse, type NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { employeeFaceEmbeddingTable, employeeTable } from '@/db/schema';
import { verifyTimingSafeToken } from '@/lib/auth';
import { decryptEmbedding } from '@/lib/crypto';
import {
  getFaceMinAntispoofScore,
  getFaceMinLivenessScore,
  getFaceModelVersion,
  getFaceSecondBestMargin,
  getFaceSimilarityThreshold,
} from '@/lib/face';
import { getCurrentAdmin } from '@/lib/session';
import { getEffectiveOfficeSettings } from '@/lib/settings';

export interface FaceCacheEmployee {
  id: number;
  employeeCode: string;
  name: string;
  vectors: number[][];
}

export interface FaceCacheResponse {
  modelVersion: string;
  syncedAt: string;
  thresholds: {
    similarity: number;
    margin: number;
    minAntispoof: number;
    minLiveness: number;
    spoofPolicy: 'STRICT_BLOCK' | 'ALLOW_AND_FLAG';
  };
  employees: FaceCacheEmployee[];
}

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const mode = (sp.get('mode') ?? 'ADMIN').toUpperCase();
  const token = sp.get('token') ?? '';

  let restrictToEmployeeId: number | null = null;

  if (mode === 'ADMIN') {
    const admin = await getCurrentAdmin();
    if (!admin) {
      return NextResponse.json({ error: 'Admin session required.' }, { status: 401 });
    }
  } else if (mode === 'KIOSK') {
    const expected = process.env.KIOSK_ACCESS_TOKEN ?? '';
    if (!expected || !token || !verifyTimingSafeToken(token, expected)) {
      return NextResponse.json({ error: 'Invalid kiosk access token.' }, { status: 401 });
    }
  } else if (mode === 'PERSONAL') {
    if (!token) {
      return NextResponse.json({ error: 'Personal token required.' }, { status: 401 });
    }
    const [emp] = await db
      .select({ id: employeeTable.id, isActive: employeeTable.isActive })
      .from(employeeTable)
      .where(eq(employeeTable.personalToken, token))
      .limit(1);

    if (!emp || !emp.isActive) {
      return NextResponse.json(
        { error: 'Invalid or deactivated personal check-in link.' },
        { status: 401 }
      );
    }
    restrictToEmployeeId = emp.id;
  } else {
    return NextResponse.json({ error: 'Invalid mode.' }, { status: 400 });
  }

  const [settings, rows] = await Promise.all([
    getEffectiveOfficeSettings(),
    db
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
      .where(
        restrictToEmployeeId !== null
          ? eq(employeeTable.id, restrictToEmployeeId)
          : eq(employeeTable.isActive, true)
      ),
  ]);

  const modelVersion = getFaceModelVersion();
  const grouped = new Map<number, FaceCacheEmployee>();

  for (const row of rows) {
    if (row.modelVersion !== modelVersion) continue;
    const vec = decryptEmbedding({
      ciphertext: row.embeddingCiphertext,
      iv: row.encryptionIv,
      tag: row.encryptionTag,
    });

    const entry = grouped.get(row.employeeId) ?? {
      id: row.employeeId,
      employeeCode: row.employeeCode,
      name: row.employeeName,
      vectors: [],
    };
    entry.vectors.push(vec);
    grouped.set(row.employeeId, entry);
  }

  const payload: FaceCacheResponse = {
    modelVersion,
    syncedAt: new Date().toISOString(),
    thresholds: {
      similarity: getFaceSimilarityThreshold(),
      margin: getFaceSecondBestMargin(),
      minAntispoof: settings.minAntispoofScore ?? getFaceMinAntispoofScore(),
      minLiveness: getFaceMinLivenessScore(),
      spoofPolicy: settings.spoofPolicy,
    },
    employees: Array.from(grouped.values()),
  };

  return NextResponse.json(payload, {
    headers: { 'Cache-Control': 'no-store' },
  });
}

