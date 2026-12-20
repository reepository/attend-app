import {
  pgTable,
  time,
  text,
  timestamp,
  integer,
  boolean,
  pgEnum,
  real,
  jsonb,
  unique,
} from 'drizzle-orm/pg-core';

// add as many role as you like
export const roleEnum = pgEnum('role', ['ADMIN', 'SUPER_ADMIN']);
export const attendanceLogStatusEnum = pgEnum('status', [
  'CLOCKED_IN',
  'CLOCKED_OUT',
  'MISSING_CLOCK_OUT',
  'EXCUSED',
]);
export const punctualityEnum = pgEnum('punctuality', ['ON_TIME', 'LATE', 'EARLY']);
export const overtimeStatusEnum = pgEnum('overtime_approval_status', [
  'PENDING',
  'APPROVED',
  'REJECTED',
  'NONE',
]);
export const punchSourceEnum = pgEnum('punch_source', [
  'FACE_KIOSK',
  'FACE_PERSONAL',
  'ADMIN_MANUAL',
]);
export const auditLogActionEnum = pgEnum('action', [
  'BOOTSTRAP_ADMIN',
  'CREATE_ADMIN',
  'UPDATE_GEOFENCE',
  'ENROLL_FACE',
  'DELETE_FACE',
  'OVERRIDE_ATTENDANCE',
  'EXPORT_CSV',
]);
export const audioModeEnum = pgEnum('audio_mode', [
  'CHIMES_ONLY',
  'CHIMES_AND_VOICE',
  'CUSTOM_AUDIO_FILES',
  'SILENT_VISUAL_ONLY',
]);
export const earlyClockoutPolicyEnum = pgEnum('early_clockout_policy', [
  'ALLOW_AND_FLAG',
  'REQUIRE_ADMIN',
]);
export const shiftLocationOverrideEnum = pgEnum('shift_location_override', [
  'OFFICE',
  'REMOTE',
]);
export const spoofPolicyEnum = pgEnum('spoof_policy', [
  'STRICT_BLOCK',
  'ALLOW_AND_FLAG',
]);
export const spoofReviewStatusEnum = pgEnum('spoof_review_status', [
  'NONE',
  'FLAGGED',
  'APPROVED',
  'REJECTED',
]);
export const employeeRequestTypeEnum = pgEnum('employee_request_type', [
  'WFH',
  'LEAVE',
  'SICK',
]);
export const employeeRequestStatusEnum = pgEnum('employee_request_status', [
  'PENDING',
  'APPROVED',
  'REJECTED',
]);

export const adminTable = pgTable('admins', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  passwordHash: text('password_hash').notNull(),
  role: roleEnum('role').default('SUPER_ADMIN').notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  sessionVersion: integer('session_version').default(1).notNull(),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at'),
});

export const adminSessionTable = pgTable('adminSessions', {
  id: text('id').primaryKey(),
  adminId: integer('admin_id')
    .notNull()
    .references(() => adminTable.id, { onDelete: 'cascade' }),
  userAgent: text('user_agent'),
  sessionVersion: integer('session_version').default(1).notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const officeSettingTable = pgTable('officeSettings', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  officeName: text('office_name').notNull().default('Main Office'),
  latitude: real('latitude'),
  longitude: real('longitude'),
  radiusMeters: integer('radius_meters').default(100),
  maxGPSAccuracyMeters: integer('max_gps_accuracy_meters').default(100),
  geofenceEnabled: boolean('geofence_enabled').default(true),
  allowedIpCidrs: text('allowed_ip_cidrs'),
  audioMode: audioModeEnum('audio_mode').default('CHIMES_ONLY').notNull(),
  earlyClockoutPolicy: earlyClockoutPolicyEnum('early_clockout_policy')
    .default('ALLOW_AND_FLAG')
    .notNull(),
  spoofPolicy: spoofPolicyEnum('spoof_policy').default('ALLOW_AND_FLAG').notNull(),
  minAntispoofScore: real('min_antispoof_score').default(0.65).notNull(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const employeeTable = pgTable('employees', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  employeeCode: text('employee_code').unique().notNull(),
  name: text('name').notNull(),
  department: text('department'),
  personalToken: text('personal_token').unique().notNull(),
  allowOffsite: boolean('allow_offsite').default(false).notNull(),
  biometricConsentAt: timestamp('biometric_consent_at'),
  isActive: boolean('is_active').default(true).notNull(),
  archivedAt: timestamp('archived_at'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const employeeFaceEmbeddingTable = pgTable('employeeFaceEmbeddings', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  employeeId: integer('employee_id')
    .notNull()
    .references(() => employeeTable.id, { onDelete: 'cascade' }),
  embeddingCiphertext: text('embedding_ciphertext').notNull(),
  encryptionIv: text('encryption_iv').notNull(),
  encryptionTag: text('encryption_tag').notNull(),
  modelVersion: text('model_version').notNull(),
  sampleLabel: text('sample_label'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const shiftsTable = pgTable('shifts', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  name: text('name').notNull(),
  startTime: time('start_time').notNull(),
  endTime: time('end_time').notNull(),
  crossesMidnight: boolean('crosses_midnight').default(false).notNull(),
  graceLateMinutes: integer('grace_late_minutes').default(5).notNull(),
  archivedAt: timestamp('archived_at'),
});

export const employeeShiftsTable = pgTable(
  'employeeShifts',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    employeeId: integer('employee_id')
      .references(() => employeeTable.id, { onDelete: 'cascade' })
      .notNull(),
    shiftId: integer('shift_id')
      .references(() => shiftsTable.id, { onDelete: 'cascade' })
      .notNull(),
    shiftDate: text('shift_date').notNull(),
    startAtUTC: timestamp('start_at_utc').notNull(),
    endAtUTC: timestamp('end_at_utc').notNull(),
    allowOvertime: boolean('allow_overtime').default(false),
    maxOvertimeMinutes: integer('max_overtime_minutes').default(180),
    locationOverride: shiftLocationOverrideEnum('location_override'),
  },
  (table) => [
    unique('employee_shifts_emp_shift_date_unique').on(
      table.employeeId,
      table.shiftId,
      table.shiftDate
    ),
  ]
);

export const attendanceLogsTable = pgTable('attendanceLogs', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  employeeId: integer('employee_id')
    .notNull()
    .references(() => employeeTable.id, { onDelete: 'cascade' }),
  employeeShiftId: integer('employee_shift_id')
    .notNull()
    .references(() => employeeShiftsTable.id, { onDelete: 'cascade' }),
  scheduledStartUTC: timestamp('scheduled_start_utc').notNull(),
  scheduledEndUTC: timestamp('scheduled_end_utc').notNull(),
  clockInAt: timestamp('clock_in_at'),
  clockOutAt: timestamp('clock_out_at'),
  clockInLat: real('clock_in_lat'),
  clockInLng: real('clock_in_lng'),
  clockInDistanceMeters: real('clock_in_distance_m'),
  clockOutLat: real('clock_out_lat'),
  clockOutLng: real('clock_out_lng'),
  clockOutDistanceMeters: real('clock_out_distance_m'),
  status: attendanceLogStatusEnum('status').notNull(),
  punctuality: punctualityEnum('punctuality').notNull(),
  lateMinutes: integer('late_minutes').default(0),
  regularMinutes: integer('regular_minutes').default(0),
  rawOvertimeMinutes: integer('raw_overtime_minutes').default(0),
  approvedOvertimeMinutes: integer('approved_overtime_minutes').default(0),
  overtimeStatus: overtimeStatusEnum('overtime_status'),
  matchConfidence: real('match_confidence'),
  clockInAntispoofScore: real('clock_in_antispoof_score'),
  clockInLivenessScore: real('clock_in_liveness_score'),
  clockOutAntispoofScore: real('clock_out_antispoof_score'),
  clockOutLivenessScore: real('clock_out_liveness_score'),
  spoofReviewStatus: spoofReviewStatusEnum('spoof_review_status').default('NONE').notNull(),
  punchSource: punchSourceEnum('punch_source'),
  adminNote: text('admin_note'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at'),
});

export const auditLogsTable = pgTable('auditLogs', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  actorAdminId: integer('actor_admin_id').references(() => adminTable.id),
  action: auditLogActionEnum('action').notNull(),
  targetType: text('target_type'),
  targetId: text('target_id'),
  metadata: jsonb('metadata'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const employeeRequestsTable = pgTable('employeeRequests', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  employeeId: integer('employee_id')
    .notNull()
    .references(() => employeeTable.id, { onDelete: 'cascade' }),
  type: employeeRequestTypeEnum('type').notNull(),
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  reason: text('reason').notNull(),
  status: employeeRequestStatusEnum('status').default('PENDING').notNull(),
  reviewedByAdminId: integer('reviewed_by_admin_id').references(() => adminTable.id),
  reviewNote: text('review_note'),
  reviewedAt: timestamp('reviewed_at'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const companyHolidaysTable = pgTable('companyHolidays', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  date: text('date').unique().notNull(),
  name: text('name').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});
