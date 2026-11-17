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

const LOCK_NAME = "superadmin_bootstrap";
const LEASE_DURATION_MS = 60000; // 60 seconds lease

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
    leaseDurationMs = LEASE_DURATION_MS,
  } = options;

  if (!rawEmail) {
    throw new Error("Email is required for Super Admin provisioning.");
  }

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
      isPromotion = true;
      if (interactive) {
        const answer = await promptTextInput(
          `User account "${email}" already exists with role "${existingUser.role}". Explicitly promote to Super Admin? (yes/no): `
        );
        if (answer.toLowerCase() !== "yes") {
          throw new Error("Promotion cancelled by administrator.");
        }

        if (!existingUser.isActive) {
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
        }
      } else {
        if (!confirmPromotion) {
          throw new Error(
            `User account "${email}" exists. Explicit confirmPromotion flag required to promote.`
          );
        }
        if (!existingUser.isActive) {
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
    // Security check: Never accept passwords via CLI arguments!
    const args = process.argv.slice(2);
    const hasPasswordArg = args.some((arg) => arg.startsWith("--password") || arg.startsWith("-p"));
    if (hasPasswordArg) {
      console.error(
        "\n❌ SECURITY VIOLATION: Plaintext passwords are not permitted in command-line arguments."
      );
      console.error("   Passwords must be entered interactively via masked terminal input.\n");
      process.exit(1);
    }

    let emailArg;
    let nameArg;

    args.forEach((arg) => {
      if (arg.startsWith("--email=")) emailArg = arg.split("=")[1];
      if (arg.startsWith("--name=")) nameArg = arg.split("=")[1];
    });

    if (!emailArg) {
      console.error("\nUsage: node server/scripts/provisionSuperAdmin.js --email=<email> [--name=<name>]\n");
      process.exit(1);
    }

    const connectDB = require("../config/db");
    try {
      await connectDB();
      console.log("\n🔒 Initializing Super Admin Provisioning Pipeline...");
      const result = await runBootstrap({
        email: emailArg,
        name: nameArg,
        interactive: true,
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
  LOCK_NAME,
};
