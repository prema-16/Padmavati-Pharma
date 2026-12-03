const { MigrationSafetyError } = require("./migrationSafety");

const QUARANTINE_CODE = "OBSOLETE_SCRIPT_QUARANTINED";

/**
 * Fails closed immediately for obsolete Stage 2.5 Padmavati Tenant #1 scripts.
 * Under Stage 2.7 Clean Platform policy, Padmavati Pharma is NOT Tenant #1 and
 * legacy Tenant #1 migration tooling must never execute during onboarding or deployment.
 */
function assertScriptNotQuarantined(scriptName) {
  throw new MigrationSafetyError(
    QUARANTINE_CODE,
    `DISABLED / DO NOT RUN: Obsolete Tenant #1 script '${scriptName}' is quarantined under Stage 2.7 clean-platform policy.`
  );
}

/**
 * Exits immediately when an obsolete Tenant #1 script is invoked from CLI.
 */
function blockQuarantinedCli(scriptName) {
  console.error(
    `[QUARANTINED / DISABLED] '${scriptName}' is disabled under Stage 2.7 clean-platform policy and cannot be executed.`
  );
  process.exit(1);
}

module.exports = {
  QUARANTINE_CODE,
  assertScriptNotQuarantined,
  blockQuarantinedCli,
};
