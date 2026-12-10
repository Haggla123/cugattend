export default () => ({
  env: process.env.NODE_ENV ?? 'development',
  port: Number(process.env.PORT ?? 4000),
  apiPrefix: process.env.API_PREFIX ?? 'api',
  appUrl: process.env.APP_URL ?? process.env.FRONTEND_URL ?? 'http://localhost:3000',
  corsOrigins: (process.env.CORS_ORIGINS ?? 'http://localhost:3000')
    .split(',')
    .map((o) => o.trim()),
  databaseUrl: process.env.DATABASE_URL,
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  jwt: {
    secret: process.env.JWT_SECRET ?? 'dev-secret',
    expiresIn: process.env.JWT_ACCESS_EXPIRES_IN ?? '4h',
    rememberExpiresIn: process.env.JWT_REMEMBER_EXPIRES_IN ?? '7d',
  },
  staff: {
    emailDomains: (process.env.STAFF_EMAIL_DOMAINS ?? 'cug.edu.gh')
      .split(',')
      .map((domain) => domain.trim().toLowerCase())
      .filter(Boolean),
    invitationExpiryHours: Number(process.env.STAFF_INVITATION_TTL_HOURS ?? 72),
    passwordResetExpiryMinutes: Number(process.env.PASSWORD_RESET_TTL_MINUTES ?? 30),
  },
  mail: {
    host: process.env.SMTP_HOST?.trim() || '',
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER?.trim() || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.MAIL_FROM?.trim() || 'no-reply@cug.edu.gh',
  },
  webauthn: {
    origins: (process.env.WEBAUTHN_ORIGINS ?? 'http://localhost:3000')
      .split(',')
      .map((o) => o.trim()),
    rpID: process.env.WEBAUTHN_RP_ID ?? 'localhost',
    rpName: process.env.WEBAUTHN_RP_NAME ?? 'CUG Attend',
    challengeTtlSeconds: Number(process.env.WEBAUTHN_CHALLENGE_TTL_SECONDS ?? 120),
  },
  devices: {
    authCodeTtlSeconds: Number(process.env.DEVICE_AUTH_CODE_TTL_SECONDS ?? 600),
    authCodeLength: Number(process.env.DEVICE_AUTH_CODE_LENGTH ?? 8),
  },
  attendance: {
    lateAfterMinutes: Number(process.env.ATTENDANCE_LATE_AFTER_MINUTES ?? 15),
    qrTokenTtlMinutes: Number(process.env.QR_TOKEN_TTL_MINUTES ?? 120),
  },
  storage: {
    driver: process.env.STORAGE_DRIVER ?? 's3',
    localDir: process.env.STORAGE_LOCAL_DIR ?? './storage/selfies',
    maxSelfieBytes: Number(process.env.MAX_SELFIE_BYTES ?? 5242880),
    s3: {
      endpoint: process.env.S3_ENDPOINT ?? 'http://localhost:9000',
      region: process.env.S3_REGION ?? 'us-east-1',
      bucket: process.env.S3_BUCKET ?? 'cugattend-selfies',
      accessKey: process.env.S3_ACCESS_KEY ?? 'cugattend_s3_key',
      secretKey: process.env.S3_SECRET_KEY ?? 'cugattend_s3_secret_2026',
      forcePathStyle: process.env.S3_FORCE_PATH_STYLE !== 'false',
    },
  },
});
