const fs = require('fs');
const path = require('path');
const pLimit = require('p-limit');
const config = require('./config');
const logger = require('./logger');
const { loadCredentials } = require('./credentials');
const AutomationEngine = require('./automation');

/**
 * MAIN ORCHESTRATOR
 * 
 * Reads credentials from CSV, runs the automation pipeline for each user
 * with concurrency control.
 * 
 * Usage:
 *   npm start                  -- Process all users in credentials.csv
 *   npm run start:single       -- Process only the first user (for testing)
 */

async function main() {
  logger.info('========================================');
  logger.info('  Course Automation System - Starting');
  logger.info('========================================');

  // Load credentials
  const credentials = loadCredentials(config.credentialsFile);
  if (credentials.length === 0) {
    logger.error('No credentials found. Add users to credentials.csv');
    process.exit(1);
  }

  // Check for single mode (testing)
  const singleMode = process.argv.includes('--single');
  const usersToProcess = singleMode ? [credentials[0]] : credentials;

  logger.info(`Processing ${usersToProcess.length} user(s) (concurrency: ${config.maxConcurrent})`);

  // Create automation engine (AMD-specific flow baked in from recording)
  const engine = new AutomationEngine();

  // Process users with concurrency limit
  const limit = pLimit(config.maxConcurrent);
  const results = [];

  const tasks = usersToProcess.map((user) =>
    limit(async () => {
      const startTime = Date.now();
      let result;

      // Retry logic
      for (let attempt = 1; attempt <= config.maxRetries; attempt++) {
        try {
          logger.info(`[${user.email}] Attempt ${attempt}/${config.maxRetries}`);
          result = await engine.runForUser(user.email, user.password);

          if (result.status === 'success') break;
        } catch (err) {
          logger.error(`[${user.email}] Attempt ${attempt} crashed: ${err.message}`);
          result = { email: user.email, status: 'failed', error: err.message };
        }

        if (attempt < config.maxRetries) {
          const delay = attempt * 5000; // Exponential-ish backoff
          logger.info(`[${user.email}] Retrying in ${delay / 1000}s...`);
          await sleep(delay);
        }
      }

      result.duration = `${((Date.now() - startTime) / 1000).toFixed(1)}s`;
      results.push(result);
      return result;
    })
  );

  await Promise.all(tasks);

  // Summary report
  printReport(results);

  // Save results to file
  const reportPath = path.join(config.logsDir, `report-${Date.now()}.json`);
  fs.writeFileSync(reportPath, JSON.stringify(results, null, 2));
  logger.info(`Report saved: ${reportPath}`);
}

function printReport(results) {
  const success = results.filter(r => r.status === 'success').length;
  const failed = results.filter(r => r.status === 'failed').length;

  logger.info('');
  logger.info('========================================');
  logger.info('           EXECUTION REPORT');
  logger.info('========================================');
  logger.info(`Total Users:  ${results.length}`);
  logger.info(`Success:      ${success}`);
  logger.info(`Failed:       ${failed}`);
  logger.info('----------------------------------------');

  for (const r of results) {
    const icon = r.status === 'success' ? '✓' : '✗';
    const details = r.status === 'failed' ? ` (${r.error})` : '';
    logger.info(`  ${icon} ${r.email} - ${r.status} [${r.duration}]${details}`);
  }

  logger.info('========================================');
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

main().catch((err) => {
  logger.error(`Fatal error: ${err.message}`, { stack: err.stack });
  process.exit(1);
});
