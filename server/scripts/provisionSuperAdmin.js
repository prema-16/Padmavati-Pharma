/**
 * Out-of-band Super Admin Provisioning Tool
 *
 * Secure CLI script for initial platform administrator provisioning.
 * - No public HTTP endpoints
 * - Never accepts plaintext passwords in CLI arguments
 * - Uses interactive masked terminal prompt
 * - Atomic distributed lock concurrency protection via PlatformLock
 * - Lease verification before writing to database
 * - Explicit, auditable promotion of existing accounts
 */

const os = require("os");
const crypto = require("crypto");
const readline = require("readline");
const mongoose = require("mongoose");
const User = require("../models/User");
const PlatformLock = require("../models/PlatformLock");
const logger = require("../utils/logger");
const {
  DEFAULT_ALLOWED_DB_NAMES,
  DEFAULT_ALLOWED_HOSTS,
  inspectActiveConnection,
  isHostAllowlisted,
} = require("../utils/migrationSafety");

const LOCK_NAME = "superadmin_bootstrap";
const LEASE_DURATION_MS = 60000; // 60 seconds lease
const BLOCKED_PRODUCTION_HOSTS = DEFAULT_ALLOWED_HOSTS;
const BLOCKED_PRODUCTION_DB_NAMES = DEFAULT_ALLOWED_DB_NAMES.map((n) => n.toLowerCase());

/**
 * Fail-closed URI preflight run BEFORE opening any network connection.
 * Rejects missing/malformed URIs, missing database names, and known legacy production hosts/DBs.
 */
function validateMongoUriPreflight(rawUri) {
  if (typeof rawUri !== "string" || !rawUri.trim()) {
    throw new Error(
      "BOOTSTRAP BLOCKED: MONGO_URI environment variable is required. Refusing to fall back to any .env or default URI."
    );
  }

  const trimmed = rawUri.trim();
  const match = trimmed.match(/^(mongodb(?:\+srv)?):\/\/(?:[^/?#]+@)?([^/?#]+)(?:\/([^?#]*))?/i);
  if (!match) {
    throw new Error(
      "BOOTSTRAP BLOCKED: Invalid MONGO_URI format. Expected mongodb:// or mongodb+srv:// connection string."
    );
  }

  const scheme = match[1].toLowerCase();
  const rawAuthority = match[2];
  const hosts = rawAuthority
    .split(",")
    .map((segment) => {
      const s = segment.trim().toLowerCase();
      if (s.startsWith("[")) {
        const end = s.indexOf("]");
        return end !== -1 ? s.slice(1, end) : s;
      }
      return s.split(":")[0];
    })
    .filter(Boolean);

  if (hosts.length === 0) {
    throw new Error("BOOTSTRAP BLOCKED: MONGO_URI does not specify any MongoDB host.");
  }

  const rawDbName = (match[3] || "").trim();
  const dbName = rawDbName ? decodeURIComponent(rawDbName) : "";

  if (!dbName) {
    throw new Error(
      "BOOTSTRAP BLOCKED: MONGO_URI must include an explicit database name in its path."
    );
  }

  if (isHostAllowlisted(hosts, BLOCKED_PRODUCTION_HOSTS)) {
    throw new Error(
      `BOOTSTRAP BLOCKED: Refusing to connect to protected legacy production MongoDB host (${hosts.join(", ")}).`
    );
  }

  if (BLOCKED_PRODUCTION_DB_NAMES.includes(dbName.toLowerCase())) {
    throw new Error(
      `BOOTSTRAP BLOCKED: Refusing to connect to protected legacy production database "${dbName}".`
    );
  }

  return { scheme, hosts, dbName };
}

/**
 * Verifies the active Mongoose connection identity, non-production host/database,
 * optional exact --confirm-db confirmation, and MongoDB replica-set transaction support.
 */
async function assertSafeBootstrapTarget({
  conn = mongoose.connection,
  confirmDb,
  requireConfirmDb = false,
  requireReplicaSet = true,
} = {}) {
  const { dbName, hosts } = inspectActiveConnection(conn);

  if (!dbName || BLOCKED_PRODUCTION_DB_NAMES.includes(dbName.toLowerCase())) {
    throw new Error(
      `BOOTSTRAP BLOCKED: Refusing to run against protected legacy production database "${dbName || "(unknown)"}".`
    );
  }

  if (isHostAllowlisted(hosts, BLOCKED_PRODUCTION_HOSTS)) {
    throw new Error(
      `BOOTSTRAP BLOCKED: Refusing to run against protected legacy production MongoDB host (${hosts.join(", ")}).`
    );
  }

  if (requireConfirmDb) {
    if (typeof confirmDb !== "string" || !confirmDb.trim() || confirmDb.trim() !== dbName) {
      throw new Error(
        `BOOTSTRAP ABORTED: Exact database confirmation required (--confirm-db=${dbName}), got "${confirmDb || ""}".`
      );
    }
  }

  let setName = null;
  if (requireReplicaSet) {
    const admin = conn.db && typeof conn.db.admin === "function" ? conn.db.admin() : null;
    if (!admin || typeof admin.command !== "function") {
      throw new Error(
        "BOOTSTRAP BLOCKED: Unable to verify MongoDB replica-set status (admin interface unavailable)."
      );
    }
    const hello = await admin.command({ hello: 1 });
    if (!hello || !hello.setName) {
      throw new Error(
        "BOOTSTRAP BLOCKED: Target MongoDB deployment is standalone. Staging Super Admin provisioning requires a replica set."
      );
    }
    setName = hello.setName;
  }

  return { dbName, hosts, setName };
}

/**
 * Parses CLI flags without breaking values that contain '=' and rejects plaintext password flags.
 */
function parseCliArgs(args = []) {
  const hasPasswordArg = args.some(
    (arg) => arg === "-p" || arg.startsWith("--password") || arg.startsWith("-p=")
  );
  if (hasPasswordArg) {
    throw new Error(
      "SECURITY VIOLATION: Plaintext passwords are not permitted in command-line arguments."
    );
  }

  let email;
  let name;
  let confirmDb;

  for (const arg of args) {
    if (arg.startsWith("--email=")) {
      email = arg.slice("--email=".length).trim();
    } else if (arg.startsWith("--name=")) {
      name = arg.slice("--name=".length).trim();
    } else if (arg.startsWith("--confirm-db=")) {
      confirmDb = arg.slice("--confirm-db=".length).trim();
    }
  }

  return { email, name, confirmDb };
}

/**
 * Validates password complexity
 * Min 12 chars, at least 1 uppercase, 1 lowercase, 1 digit, 1 special character
 */
function validatePasswordComplexity(password) {
  if (!password || password.length < 12) {
    return "Password must be at least 12 characters long";
  }
  if (!/[A-Z]/.test(password)) {
    return "Password must contain at least one uppercase letter";
  }
  if (!/[a-z]/.test(password)) {
    return "Password must contain at least one lowercase letter";
  }
  if (!/[0-9]/.test(password)) {
    return "Password must contain at least one digit";
  }
  if (!/[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password)) {
    return "Password must contain at least one special character";
  }
  return null;
}

/**
 * Prompts user for hidden input in terminal
 */
function promptHiddenInput(query) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });

    const stdin = process.openStdin();
    const onDataHandler = (char) => {
      char = char + "";
      switch (char) {
        case "\n":
        case "\r":
        case "\u0004":
          stdin.removeListener("data", onDataHandler);
          break;
        default:
          process.stdout.write("\x1B[2K\x1B[200D" + query + "*".repeat(rl.line.length));
          break;
      }
    };

    process.stdin.on("data", onDataHandler);

    rl.question(query, (value) => {
      rl.close();
      process.stdout.write("\n");
      resolve(value);
    });
  });
}

function promptTextInput(query) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    rl.question(query, (value) => {
      rl.close();
      resolve(value.trim());
    });
  });
}

/**
 * Core bootstrap logic
 * Exported for testability and CLI execution
 */
async function runBootstrap(options = {}) {
  const {
    email: rawEmail,
    name: rawName,
    password: providedPassword,
    confirmPassword: providedConfirmPassword,
    interactive = true,
    confirmPromotion = false,
    confirmReactivation = false,
    disablePromotion = false,
    confirmDb,
    requireConfirmDb = false,
    requireReplicaSet = true,
    connection = mongoose.connection,
    leaseDurationMs = LEASE_DURATION_MS,
  } = options;

  if (!rawEmail) {
    throw new Error("Email is required for Super Admin provisioning.");
  }

  await assertSafeBootstrapTarget({
    conn: connection,
    confirmDb,
    requireConfirmDb,
    requireReplicaSet,
  });

  const email = rawEmail.trim().toLowerCase().normalize("NFKC");
  const name = (rawName || "Platform Superadmin").trim();
  const lockedBy = `${os.hostname()}-${process.pid}-${crypto.randomUUID()}`;

  // 1. Acquire atomic distributed lock
  const lockResult = await PlatformLock.acquireLock(LOCK_NAME, lockedBy, leaseDurationMs);
  if (!lockResult.success) {
    throw new Error(
      `BOOTSTRAP LOCKED: Concurrency conflict or active lease held. ${lockResult.reason || ""}`
    );
  }

  try {
    // 2. Guard: verify no active Super Admin already exists
    const existingSuperAdmin = await User.findOne({ isSuperAdmin: true, isActive: true });
    if (existingSuperAdmin) {
      throw new Error(
        `BOOTSTRAP REJECTED: An active Super Admin already exists (${existingSuperAdmin.email}). Repeated bootstrap is prohibited.`
      );
    }

    // 3. Inspect existing user account with matching email
    const existingUser = await User.findOne({ email }).select("+password");
    let isPromotion = false;
    let shouldReactivate = false;

    if (existingUser) {
      if (existingUser.role === "customer") {
        throw new Error(
          `BOOTSTRAP BLOCKED: Customer account "${email}" cannot be promoted to Super Admin.`
        );
      }

      if (disablePromotion) {
        throw new Error(
          `BOOTSTRAP ABORTED: Account "${email}" already exists (role: "${existingUser.role}"). Fresh Super Admin creation only — existing user promotion is disabled.`
        );
      }

      if (!confirmPromotion) {
        throw new Error(
          `BOOTSTRAP ABORTED: Account "${email}" already exists (role: "${existingUser.role}"). Fresh Super Admin creation only — Explicit confirmPromotion flag required.`
        );
      }

      isPromotion = true;
      if (!existingUser.isActive) {
        if (interactive) {
          const reactivateAnswer = await promptTextInput(
            `User account "${email}" is currently DEACTIVATED. Explicitly reactivate during promotion? (yes/no): `
          );
          if (reactivateAnswer.toLowerCase() === "yes") {
            shouldReactivate = true;
          } else {
            throw new Error(
              "PROMOTION BLOCKED: Target account is deactivated and reactivation was not approved."
            );
          }
        } else {
          if (!confirmReactivation) {
            throw new Error(
              `User account "${email}" is currently deactivated. Explicit confirmReactivation flag required to reactivate during promotion.`
            );
          }
          shouldReactivate = true;
        }
      }
    }

    // 4. Secure Password Collection
    let password = providedPassword;
    let confirm = providedConfirmPassword;

    if (interactive) {
      password = await promptHiddenInput("Enter Super Admin password (min 12 chars, hidden): ");
      confirm = await promptHiddenInput("Confirm Super Admin password (hidden): ");
    }

    if (!password || !confirm) {
      throw new Error("Password and confirmation are required.");
    }

    if (password !== confirm) {
      throw new Error("Passwords do not match.");
    }

    const complexityError = validatePasswordComplexity(password);
    if (complexityError) {
      throw new Error(`Password complexity error: ${complexityError}`);
    }

    // 5. CRITICAL LEASE CHECK: Verify lock ownership has not expired during typing
    const isStillValid = await PlatformLock.isLockValid(LOCK_NAME, lockedBy);
    if (!isStillValid) {
      throw new Error(
        "BOOTSTRAP ABORTED: Lock lease expired before confirmation. Database write blocked."
      );
    }

    // 6. Write to database
    let adminRecord;
    if (isPromotion) {
      existingUser.isSuperAdmin = true;
      if (shouldReactivate) {
        existingUser.isActive = true;
      }
      existingUser.password = password; // pre-save hook will hash with bcrypt 12 rounds
      existingUser.tokenVersion = (existingUser.tokenVersion || 0) + 1; // Invalidate all prior sessions
      existingUser.passwordChangedAt = new Date();
      await existingUser.save();
      adminRecord = existingUser;

      logger.info("Existing account promoted to Super Admin", {
        userId: adminRecord._id,
        email: adminRecord.email,
        source: "cli_bootstrap_promotion",
      });
    } else {
      adminRecord = await User.create({
        name,
        email,
        password,
        role: "owner",
        isSuperAdmin: true,
        isActive: true,
        isEmailVerified: true,
      });

      logger.info("Initial Super Admin account created", {
        userId: adminRecord._id,
        email: adminRecord.email,
        source: "cli_bootstrap_create",
      });
    }

    return {
      success: true,
      action: isPromotion ? "promoted" : "created",
      userId: adminRecord._id,
      email: adminRecord.email,
    };
  } finally {
    // 7. Safe Lock Release by Owner
    await PlatformLock.releaseLock(LOCK_NAME, lockedBy);
  }
}

// CLI Entrypoint
if (require.main === module) {
  (async () => {
    let parsedArgs;
    try {
      parsedArgs = parseCliArgs(process.argv.slice(2));
    } catch (argErr) {
      console.error(`\n❌ ${argErr.message}`);
      console.error("   Passwords must be entered interactively via masked terminal input.\n");
      process.exit(1);
    }

    const { email: emailArg, name: nameArg, confirmDb } = parsedArgs;

    if (!emailArg || !confirmDb) {
      console.error(
        "\nUsage: node server/scripts/provisionSuperAdmin.js --email=<email> --confirm-db=<stagingDbName> [--name=<name>]\n"
      );
      process.exit(1);
    }

    let preflight;
    try {
      preflight = validateMongoUriPreflight(process.env.MONGO_URI);
    } catch (preflightErr) {
      console.error(`\n❌ ${preflightErr.message}\n`);
      process.exit(1);
    }

    if (confirmDb !== preflight.dbName) {
      console.error(
        `\n❌ BOOTSTRAP ABORTED: --confirm-db="${confirmDb}" does not match target MONGO_URI database "${preflight.dbName}".\n`
      );
      process.exit(1);
    }

    const connectDB = require("../config/db");
    try {
      await connectDB();
      const target = await assertSafeBootstrapTarget({
        conn: mongoose.connection,
        confirmDb,
        requireConfirmDb: true,
        requireReplicaSet: true,
      });

      console.log(
        `\n🔒 Initializing Staging Super Admin Provisioning Pipeline (db=${target.dbName}, hosts=${target.hosts.join(",")}, replicaSet=${target.setName})...`
      );
      const result = await runBootstrap({
        email: emailArg,
        name: nameArg,
        interactive: true,
        disablePromotion: true,
        confirmPromotion: false,
        confirmDb,
        requireConfirmDb: true,
        requireReplicaSet: true,
      });
      console.log(`\n✅ Super Admin successfully ${result.action}: ${result.email} (ID: ${result.userId})\n`);
      process.exit(0);
    } catch (err) {
      console.error(`\n❌ Super Admin Provisioning Failed: ${err.message}\n`);
      process.exit(1);
    }
  })();
}

module.exports = {
  runBootstrap,
  validatePasswordComplexity,
  validateMongoUriPreflight,
  assertSafeBootstrapTarget,
  parseCliArgs,
  LOCK_NAME,
  BLOCKED_PRODUCTION_HOSTS,
  BLOCKED_PRODUCTION_DB_NAMES,
};
