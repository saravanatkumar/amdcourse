const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });

const BASE_DIR = path.resolve(__dirname, '..');

const config = {
  // AI
  openaiApiKey: process.env.OPENAI_API_KEY || '',
  aiModel: process.env.AI_MODEL || 'gpt-4o',

  // AWS
  awsAccessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
  awsSecretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
  awsRegion: process.env.AWS_REGION || 'us-east-1',
  s3BucketName: process.env.S3_BUCKET_NAME || 'course-certificates',

  // Course
  courseUrl: process.env.COURSE_URL || '',
  credentialsFile: path.resolve(BASE_DIR, process.env.CREDENTIALS_FILE || 'credentials.csv'),

  // Automation
  headless: (process.env.HEADLESS || 'true') === 'true',
  slowMo: parseInt(process.env.SLOW_MO || '100', 10),
  maxConcurrent: parseInt(process.env.MAX_CONCURRENT || '3', 10),
  maxRetries: parseInt(process.env.MAX_RETRIES || '3', 10),
  screenshotOnError: (process.env.SCREENSHOT_ON_ERROR || 'true') === 'true',
  videoSpeed: parseInt(process.env.VIDEO_SPEED || '12', 10),
  videoSkipToEnd: (process.env.VIDEO_SKIP_TO_END || 'true') === 'true',

  // Logging
  logLevel: process.env.LOG_LEVEL || 'info',

  // Paths
  baseDir: BASE_DIR,
  recordingsDir: path.join(BASE_DIR, 'recordings'),
  screenshotsDir: path.join(BASE_DIR, 'screenshots'),
  certificatesDir: path.join(BASE_DIR, 'certificates'),
  logsDir: path.join(BASE_DIR, 'logs'),
};

// Ensure directories exist
[config.recordingsDir, config.screenshotsDir, config.certificatesDir, config.logsDir].forEach(dir => {
  fs.mkdirSync(dir, { recursive: true });
});

module.exports = config;
