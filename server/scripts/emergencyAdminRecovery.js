/**
 * Emergency Super Admin Recovery Tool (Console Only)
 *
 * Used out-of-band when a Super Admin account is compromised, locked, or credentials lost.
 * - Requires authenticated direct shell access to server host
 * - Zero public HTTP endpoints
 * - Never accepts plaintext passwords in CLI arguments
 * - Prompts interactively with masked input
 * - Automatically revokes all existing sessions by incrementing tokenVersion
 */

const readline = require("readline");
const mongoose = require("mongoose");
const User = require("../models/User");
const logger = require("../utils/logger");
const { validatePasswordComplexity } = require("./provisionSuperAdmin");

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

async function runEmergencyRecovery(options = {}) {
  const {
    email: rawEmail,
    password: providedPassword,
    confirmPassword: providedConfirmPassword,
    interactive = true,
  } = options;

  if (!rawEmail) {
    throw new Error("Email is required for emergency recovery.");
  }

  const email = rawEmail.trim().toLowerCase().normalize("NFKC");
  const user = await User.findOne({ email, isSuperAdmin: true }).select("+password");

  if (!user) {
    throw new Error(`RECOVERY FAILED: No active Super Admin account found with email "${email}".`);
  }

  let password = providedPassword;
  let confirm = providedConfirmPassword;

  if (interactive) {
    password = await promptHiddenInput("Enter NEW Super Admin password (min 12 chars, hidden): ");
    confirm = await promptHiddenInput("Confirm NEW Super Admin password (hidden): ");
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

  // Update password & immediately revoke all existing sessions
  user.password = password;
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  user.passwordChangedAt = new Date();
  user.isActive = true;
  await user.save();

  logger.warn("Emergency Super Admin password recovery executed via console", {
    userId: user._id,
    email: user.email,
    source: "cli_emergency_recovery",
  });

  return {
    success: true,
    email: user.email,
    userId: user._id,
  };
}

// CLI Entrypoint
if (require.main === module) {
  (async () => {
    const args = process.argv.slice(2);
    if (args.some((arg) => arg.startsWith("--password") || arg.startsWith("-p"))) {
      console.error("\n❌ SECURITY VIOLATION: Passwords must not be passed via CLI arguments.\n");
      process.exit(1);
    }

    let emailArg;
    args.forEach((arg) => {
      if (arg.startsWith("--email=")) emailArg = arg.split("=")[1];
    });

    if (!emailArg) {
      console.error("\nUsage: node server/scripts/emergencyAdminRecovery.js --email=<email>\n");
      process.exit(1);
    }

    const connectDB = require("../config/db");
    try {
      await connectDB();
      console.log("\n🚨 Initializing Emergency Super Admin Recovery Pipeline...");
      const result = await runEmergencyRecovery({ email: emailArg, interactive: true });
      console.log(`\n✅ Emergency Recovery Complete for: ${result.email}. All prior sessions revoked.\n`);
      process.exit(0);
    } catch (err) {
      console.error(`\n❌ Recovery Failed: ${err.message}\n`);
      process.exit(1);
    }
  })();
}

module.exports = { runEmergencyRecovery };
