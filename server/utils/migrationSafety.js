const crypto = require("crypto");
const mongoose = require("mongoose");
const logger = require("./logger");
const scrubSecrets = require("./scrubSecrets");
const { redactConnectionString } = scrubSecrets;

let BSON;
try {
  ({ BSON } = require("bson"));
} catch {
  BSON = null;
}

const DEFAULT_ALLOWED_DB_NAMES = Object.freeze(["pharmaDB"]);
const DEFAULT_ALLOWED_HOSTS = Object.freeze(["cluster0.gz75iug.mongodb.net"]);
const MAX_BSON_DOC_BYTES = 16 * 1024 * 1024;
const DEFAULT_BATCH_MAX_COUNT = 500;
const DEFAULT_BATCH_MAX_BYTES = 8 * 1024 * 1024;

class MigrationSafetyError extends Error {
  constructor(code, message, details = {}) {
    super(redactConnectionString(message));
    this.name = "MigrationSafetyError";
    this.code = code;
    this.details = scrubSecrets(details);
  }
}

function timingSafeTokenEqual(provided, expected) {
  if (typeof provided !== "string" || typeof expected !== "string") return false;
  if (!provided || !expected || expected.length < 16) return false;
  const bufA = Buffer.from(provided, "utf8");
  const bufB = Buffer.from(expected, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Extracts normalized database name and cluster hostnames from active Mongoose connection
 * without exposing connection credentials.
 */
function inspectActiveConnection(conn = mongoose.connection) {
  if (!conn || conn.readyState !== 1 || !conn.db) {
    throw new MigrationSafetyError(
      "DB_NOT_CONNECTED",
      "Mongoose connection must be connected (readyState === 1) before migration safety checks"
    );
  }

  const dbName = conn.db.databaseName || conn.name;
  const hosts = new Set();

  if (conn.host) {
    hosts.add(String(conn.host).toLowerCase());
  }

  const client = typeof conn.getClient === "function" ? conn.getClient() : conn.client;
  const srvHost = client?.s?.options?.srvHost || client?.options?.srvHost;
  if (srvHost) {
    hosts.add(String(srvHost).toLowerCase());
  }

  const optHosts = client?.options?.hosts || client?.s?.options?.hosts;
  if (Array.isArray(optHosts)) {
    for (const h of optHosts) {
      const hostName = typeof h === "string" ? h.split(":")[0] : h?.host;
      if (hostName) hosts.add(String(hostName).toLowerCase());
    }
  }

  const serverKeys = client?.topology?.s?.description?.servers;
  if (serverKeys && typeof serverKeys.keys === "function") {
    for (const addr of serverKeys.keys()) {
      const hostPart = String(addr).split(":")[0];
      if (hostPart) hosts.add(hostPart.toLowerCase());
    }
  }

  return {
    dbName,
    hosts: Array.from(hosts),
  };
}

function isHostAllowlisted(actualHosts, allowedHosts) {
  if (!Array.isArray(actualHosts) || actualHosts.length === 0) return false;
  if (!Array.isArray(allowedHosts) || allowedHosts.length === 0) return false;

  const normalizedAllowed = allowedHosts
    .map((h) => String(h).trim().toLowerCase().split(":")[0])
    .filter((h) => h && h !== "*");

  if (normalizedAllowed.length === 0) return false;

  return actualHosts.some((host) => {
    const cleanHost = host.split(":")[0];
    return normalizedAllowed.some(
      (allowed) => cleanHost === allowed || cleanHost.endsWith(`.${allowed}`)
    );
  });
}

function isLocalHostOnly(hosts) {
  if (!Array.isArray(hosts) || hosts.length === 0) return false;
  return hosts.every((h) => {
    const name = h.split(":")[0];
    return name === "127.0.0.1" || name === "localhost" || name === "::1";
  });
}

/**
 * Validates target DB identity, host allowlist, environment certainty, replica set capability,
 * and production write approval before any migration or inspection runs.
 */
async function validateTargetEnvironment(options = {}) {
  const {
    dryRun = true,
    nodeEnv = process.env.NODE_ENV,
    allowedDbNames = DEFAULT_ALLOWED_DB_NAMES,
    allowedHosts = DEFAULT_ALLOWED_HOSTS,
    requireReplicaSet = true,
    confirmRemoteNonProdTarget = null,
    productionApprovalToken = process.env.MIGRATION_PROD_APPROVAL_TOKEN,
    expectedProductionApprovalToken = process.env.MIGRATION_PROD_APPROVAL_TOKEN,
    targetDbSignOff = null,
    backupVerified = false,
    connection = mongoose.connection,
  } = options;

  if (!nodeEnv || typeof nodeEnv !== "string" || !nodeEnv.trim()) {
    throw new MigrationSafetyError(
      "ENV_AMBIGUOUS",
      "NODE_ENV is unset or empty; refusing to execute with ambiguous environment classification"
    );
  }

  const normalizedEnv = nodeEnv.trim().toLowerCase();
  const { dbName, hosts } = inspectActiveConnection(connection);

  if (!Array.isArray(allowedDbNames) || allowedDbNames.length === 0 || !allowedDbNames.includes(dbName)) {
    throw new MigrationSafetyError(
      "DB_ALLOWLIST_REJECTED",
      `Target database '${dbName}' is not in the authorized database allowlist`,
      { dbName, allowedDbNames }
    );
  }

  if (!isHostAllowlisted(hosts, allowedHosts)) {
    throw new MigrationSafetyError(
      "HOST_ALLOWLIST_REJECTED",
      `Target cluster hosts [${hosts.join(", ")}] are not in the authorized host allowlist`,
      { hosts, allowedHosts }
    );
  }

  const isLocal = isLocalHostOnly(hosts);

  // Refuse live writes when NODE_ENV != production targets a remote cluster without explicit sign-off
  if (!isLocal && normalizedEnv !== "production" && dryRun === false) {
    if (confirmRemoteNonProdTarget !== dbName) {
      throw new MigrationSafetyError(
        "ENV_REMOTE_NONPROD_AMBIGUITY",
        `Refusing mutating execution against remote hosts [${hosts.join(", ")}] under NODE_ENV='${normalizedEnv}' without explicit target sign-off`,
        { dbName, hosts, nodeEnv: normalizedEnv }
      );
    }
  }

  // Production approval gate for any mutating execution
  if (normalizedEnv === "production" && dryRun === false) {
    if (!targetDbSignOff || targetDbSignOff !== dbName) {
      throw new MigrationSafetyError(
        "PRODUCTION_SIGNOFF_REQUIRED",
        `Production execution requires explicit targetDbSignOff matching '${dbName}'`,
        { dbName }
      );
    }
    if (backupVerified !== true) {
      throw new MigrationSafetyError(
        "BACKUP_VERIFICATION_REQUIRED",
        "Production execution requires verified backup restoration confirmation (backupVerified: true)",
        { dbName }
      );
    }
    if (!timingSafeTokenEqual(productionApprovalToken, expectedProductionApprovalToken)) {
      throw new MigrationSafetyError(
        "PRODUCTION_APPROVAL_REQUIRED",
        "Production execution refused: missing or invalid separate MIGRATION_PROD_APPROVAL_TOKEN",
        { dbName }
      );
    }
  }

  let isReplicaSet = false;
  let replicaSetName = null;
  try {
    const hello = await connection.db.admin().command({ hello: 1 });
    isReplicaSet = Boolean(hello && (hello.setName || hello.isreplicaset));
    replicaSetName = hello?.setName || null;
  } catch {
    const client = typeof connection.getClient === "function" ? connection.getClient() : connection.client;
    const topoType = client?.topology?.s?.description?.type || "";
    isReplicaSet = /ReplicaSet/i.test(topoType);
  }

  if (requireReplicaSet && !isReplicaSet) {
    throw new MigrationSafetyError(
      "REPLICA_SET_REQUIRED",
      "Atomic migration transactions require a MongoDB replica set; standalone instance rejected"
    );
  }

  return {
    verified: true,
    dryRun: Boolean(dryRun),
    nodeEnv: normalizedEnv,
    dbName,
    hosts,
    isLocal,
    isReplicaSet,
    replicaSetName,
  };
}

/**
 * Deterministic RFC-8785-compatible canonical JSON serializer for immutable field checksums.
 */
function canonicalSerialize(value) {
  if (value === null) return "null";
  if (value === undefined) return "null";

  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "null";
    if (Object.is(value, -0)) return "0";
    return Number.isInteger(value) ? String(value) : Number(value.toFixed(6)).toString();
  }

  if (typeof value === "boolean" || typeof value === "string") {
    return JSON.stringify(value);
  }

  if (value instanceof Date) {
    return JSON.stringify(value.toISOString());
  }

  if (
    value instanceof mongoose.Types.ObjectId ||
    value?._bsontype === "ObjectId" ||
    value?._bsontype === "ObjectID"
  ) {
    return JSON.stringify(value.toHexString ? value.toHexString() : String(value));
  }

  if (value instanceof RegExp) {
    return JSON.stringify(value.toString());
  }

  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalSerialize(item)).join(",")}]`;
  }

  if (typeof value === "object") {
    const plain = typeof value.toObject === "function" ? value.toObject({ getters: false, virtuals: false }) : value;
    const keys = Object.keys(plain)
      .filter((k) => plain[k] !== undefined)
      .sort();
    const entries = keys.map((k) => `${JSON.stringify(k)}:${canonicalSerialize(plain[k])}`);
    return `{${entries.join(",")}}`;
  }

  return JSON.stringify(String(value));
}

/**
 * Computes deterministic SHA-256 checksum over a document excluding specified volatile/migration fields.
 */
function computeDocumentChecksum(doc, excludeFields = ["store", "userModel", "archivedItems", "updatedAt", "__v"]) {
  const raw = typeof doc.toObject === "function" ? doc.toObject({ getters: false, virtuals: false }) : { ...doc };
  const filtered = {};
  const excludedSet = new Set(excludeFields);

  for (const key of Object.keys(raw)) {
    if (!excludedSet.has(key)) {
      filtered[key] = raw[key];
    }
  }

  const serialized = canonicalSerialize(filtered);
  return crypto.createHash("sha256").update(serialized, "utf8").digest("hex");
}

function estimateBsonSize(doc) {
  const plain = typeof doc?.toObject === "function" ? doc.toObject({ getters: false, virtuals: false }) : doc;
  if (BSON && typeof BSON.calculateObjectSize === "function") {
    return BSON.calculateObjectSize(plain);
  }
  return Buffer.byteLength(canonicalSerialize(plain), "utf8");
}

/**
 * Accumulates documents into bounded batches satisfying BOTH <= maxCount and <= maxBytes (~8 MB BSON).
 */
class AdaptiveBatchAccumulator {
  constructor(maxCount = DEFAULT_BATCH_MAX_COUNT, maxBytes = DEFAULT_BATCH_MAX_BYTES) {
    if (maxCount < 1) throw new Error("maxCount must be >= 1");
    if (maxBytes < 64) throw new Error("maxBytes must be >= 64");
    this.maxCount = maxCount;
    this.maxBytes = maxBytes;
    this.currentBatch = [];
    this.currentBytes = 0;
  }

  add(doc) {
    const docSize = estimateBsonSize(doc);
    if (docSize >= MAX_BSON_DOC_BYTES) {
      throw new MigrationSafetyError(
        "DOCUMENT_EXCEEDS_MAX_BSON",
        `Document ${doc?._id} exceeds MongoDB 16 MB BSON limit (${docSize} bytes)`
      );
    }

    let emitted = null;
    if (
      this.currentBatch.length > 0 &&
      (this.currentBatch.length >= this.maxCount || this.currentBytes + docSize > this.maxBytes)
    ) {
      emitted = {
        docs: this.currentBatch,
        bytes: this.currentBytes,
      };
      this.currentBatch = [];
      this.currentBytes = 0;
    }

    this.currentBatch.push(doc);
    this.currentBytes += docSize;
    return emitted;
  }

  flush() {
    if (this.currentBatch.length === 0) return null;
    const remaining = {
      docs: this.currentBatch,
      bytes: this.currentBytes,
    };
    this.currentBatch = [];
    this.currentBytes = 0;
    return remaining;
  }
}

function splitIntoAdaptiveBatches(docs, maxCount = DEFAULT_BATCH_MAX_COUNT, maxBytes = DEFAULT_BATCH_MAX_BYTES) {
  const accumulator = new AdaptiveBatchAccumulator(maxCount, maxBytes);
  const batches = [];

  for (const doc of docs) {
    const ready = accumulator.add(doc);
    if (ready) batches.push(ready);
  }
  const last = accumulator.flush();
  if (last) batches.push(last);

  return batches;
}

/**
 * Structured migration logger carrying runId/batchId and redacting secrets/URIs.
 */
function createMigrationLogger({ runId, phase = "migration", maxBufferedLogs = 500 } = {}) {
  const effectiveRunId = runId || `run_${crypto.randomUUID()}`;
  const entries = [];

  const emit = (level, message, meta = {}) => {
    const cleanMessage = redactConnectionString(String(message));
    const cleanMeta = scrubSecrets({
      runId: effectiveRunId,
      phase,
      ...meta,
    });
    const entry = {
      timestamp: new Date().toISOString(),
      level,
      message: cleanMessage,
      ...cleanMeta,
    };

    if (entries.length < maxBufferedLogs) {
      entries.push(entry);
    }

    if (typeof logger[level] === "function") {
      logger[level](cleanMessage, cleanMeta);
    } else {
      logger.info(cleanMessage, cleanMeta);
    }

    return entry;
  };

  return {
    runId: effectiveRunId,
    info: (msg, meta) => emit("info", msg, meta),
    warn: (msg, meta) => emit("warn", msg, meta),
    error: (msg, meta) => emit("error", msg, meta),
    getEntries: () => [...entries],
  };
}

module.exports = {
  DEFAULT_ALLOWED_DB_NAMES,
  DEFAULT_ALLOWED_HOSTS,
  DEFAULT_BATCH_MAX_COUNT,
  DEFAULT_BATCH_MAX_BYTES,
  MigrationSafetyError,
  timingSafeTokenEqual,
  inspectActiveConnection,
  isHostAllowlisted,
  isLocalHostOnly,
  validateTargetEnvironment,
  canonicalSerialize,
  computeDocumentChecksum,
  estimateBsonSize,
  AdaptiveBatchAccumulator,
  splitIntoAdaptiveBatches,
  createMigrationLogger,
};
