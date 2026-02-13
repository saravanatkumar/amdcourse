const fs = require('fs');
const { parse } = require('csv-parse/sync');
const logger = require('./logger');

function loadCredentials(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Credentials file not found: ${filePath}`);
  }

  const content = fs.readFileSync(filePath, 'utf-8');
  const records = parse(content, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
  });

  logger.info(`Loaded ${records.length} credentials from ${filePath}`);
  return records;
}

module.exports = { loadCredentials };
