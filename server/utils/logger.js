/**
 * Winston structured logger for Veyora Multi-Tenant backend.
 *
 * - production  : JSON format → stdout/stderr only (no file transports)
 * - development : colorized human-readable printf format → console
 * - test        : silent (suppress all output)
 *
 * Sensitive metadata is scrubbed via scrubSecrets before every log entry.
 */

const { createLogger, format, transports } = require("winston");
const scrubSecrets = require("./scrubSecrets");

const { combine, timestamp, printf, colorize, json, errors } = format;

const env = process.env.NODE_ENV || "development";

// ---------------------------------------------------------------------------
// Custom format: scrub metadata then emit
// ---------------------------------------------------------------------------
const scrubFormat = format((info) => {
  // Scrub any extra metadata keys beyond the standard ones
  const { level, message, timestamp: ts, stack, ...meta } = info;
  const scrubbed = scrubSecrets(meta);
  return Object.assign(info, scrubbed);
})();

// ---------------------------------------------------------------------------
// Development format
// ---------------------------------------------------------------------------
const devFormat = combine(
  colorize({ all: true }),
  timestamp({ format: "YYYY-MM-DDTHH:mm:ss.SSSZ" }),
  errors({ stack: true }),
  scrubFormat,
  printf(({ level, message, timestamp: ts, stack, ...meta }) => {
    const metaStr = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : "";
    return `${ts} [${level}]: ${stack || message}${metaStr}`;
  })
);

// ---------------------------------------------------------------------------
// Production format
// ---------------------------------------------------------------------------
const prodFormat = combine(
  timestamp({ format: "YYYY-MM-DDTHH:mm:ss.SSSZ" }),
  errors({ stack: true }),
  scrubFormat,
  json()
);

// ---------------------------------------------------------------------------
// Build transport list
// ---------------------------------------------------------------------------
function buildTransports() {
  if (env === "test") {
    // silent — return no transports (level set to silent below)
    return [new transports.Console({ silent: true })];
  }

  if (env === "production") {
    return [
      // stdout for info and below
      new transports.Console({
        stderrLevels: ["error"],
        format: prodFormat,
      }),
    ];
  }

  // development (default)
  return [
    new transports.Console({
      format: devFormat,
    }),
  ];
}

// ---------------------------------------------------------------------------
// Logger instance
// ---------------------------------------------------------------------------
const logger = createLogger({
  level: env === "test" ? "silent" : env === "production" ? "info" : "debug",
  silent: env === "test",
  levels: {
    error: 0,
    warn: 1,
    info: 2,
    http: 3,
    debug: 4,
  },
  transports: buildTransports(),
  exitOnError: false,
});

// ---------------------------------------------------------------------------
// Morgan-compatible HTTP stream
// ---------------------------------------------------------------------------
const morganStream = {
  stream: {
    write: (message) => logger.http(message.trim()),
  },
};

module.exports = logger;
module.exports.morganStream = morganStream;
