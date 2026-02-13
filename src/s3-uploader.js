const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
const fs = require('fs');
const path = require('path');
const config = require('./config');
const logger = require('./logger');

const s3 = new S3Client({
  region: config.awsRegion,
  credentials: {
    accessKeyId: config.awsAccessKeyId,
    secretAccessKey: config.awsSecretAccessKey,
  },
});

/**
 * Download certificate from page and upload to S3
 */
async function downloadAndUploadCertificate(page, userEmail) {
  const log = (msg) => logger.info(msg, { user: userEmail });
  const safeEmail = userEmail.replace(/[^a-zA-Z0-9]/g, '_');
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');

  // Strategy 1: Look for a download link/button on the certificate page
  let certPath = null;

  try {
    // Wait for potential download when clicking certificate button
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 10000 }).catch(() => null),
      clickCertificateButton(page),
    ]);

    if (download) {
      certPath = path.join(config.certificatesDir, `${safeEmail}-${timestamp}.pdf`);
      await download.saveAs(certPath);
      log(`Certificate downloaded: ${certPath}`);
    }
  } catch (err) {
    log(`No download triggered, trying screenshot method: ${err.message}`);
  }

  // Strategy 2: Take a screenshot of the certificate page
  if (!certPath) {
    certPath = path.join(config.certificatesDir, `${safeEmail}-${timestamp}.png`);
    await page.screenshot({ path: certPath, fullPage: true });
    log(`Certificate screenshot saved: ${certPath}`);
  }

  // Upload to S3
  const s3Key = `certificates/${safeEmail}/${path.basename(certPath)}`;
  await uploadToS3(certPath, s3Key, userEmail);

  return { localPath: certPath, s3Key };
}

/**
 * Try various selectors to click a certificate download button
 */
async function clickCertificateButton(page) {
  const selectors = [
    'text="Download Certificate"',
    'text="Download"',
    'text="Get Certificate"',
    'text="View Certificate"',
    'a[href*="certificate"]',
    'button:has-text("certificate")',
    '[data-testid="certificate"]',
    '.certificate-download',
  ];

  for (const selector of selectors) {
    try {
      await page.click(selector, { timeout: 2000 });
      return;
    } catch {
      // Try next selector
    }
  }

  logger.warn('Could not find certificate download button');
}

/**
 * Upload a file to S3
 */
async function uploadToS3(filePath, s3Key, userEmail) {
  const log = (msg) => logger.info(msg, { user: userEmail });

  const fileContent = fs.readFileSync(filePath);
  const contentType = filePath.endsWith('.pdf') ? 'application/pdf' : 'image/png';

  const command = new PutObjectCommand({
    Bucket: config.s3BucketName,
    Key: s3Key,
    Body: fileContent,
    ContentType: contentType,
    Metadata: {
      'user-email': userEmail,
      'uploaded-at': new Date().toISOString(),
    },
  });

  await s3.send(command);
  log(`Uploaded to S3: s3://${config.s3BucketName}/${s3Key}`);

  return `s3://${config.s3BucketName}/${s3Key}`;
}

module.exports = { downloadAndUploadCertificate, uploadToS3 };
