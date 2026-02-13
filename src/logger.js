const winston = require('winston');
const path = require('path');
const config = require('./config');

const logger = winston.createLogger({
  level: config.logLevel,
  format: winston.format.combine(
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    winston.format.errors({ stack: true }),
    winston.format.printf(({ timestamp, level, message, stack, user }) => {
      const userTag = user ? ` [${user}]` : '';
      const msg = stack || message;
      return `${timestamp} | ${level.toUpperCase()}${userTag} | ${msg}`;
    })
  ),
  transports: [
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.printf(({ timestamp, level, message, stack, user }) => {
          const userTag = user ? ` [${user}]` : '';
          const msg = stack || message;
          return `${timestamp} | ${level}${userTag} | ${msg}`;
        })
      ),
    }),
    new winston.transports.File({
      filename: path.join(config.logsDir, 'automation.log'),
      maxsize: 10 * 1024 * 1024, // 10MB
      maxFiles: 5,
    }),
    new winston.transports.File({
      filename: path.join(config.logsDir, 'error.log'),
      level: 'error',
    }),
  ],
});

module.exports = logger;
