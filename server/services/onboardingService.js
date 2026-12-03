const crypto = require("crypto");
const mongoose = require("mongoose");
const User = require("../models/User");
const Store = require("../models/Store");
const StoreMembership = require("../models/StoreMembership");
const PlatformAuditLog = require("../models/PlatformAuditLog");
const PlatformIdempotency = require("../models/PlatformIdempotency");
const sendEmail = require("../utils/sendEmail");
const hashPayload = require("../utils/hashPayload");
const logger = require("../utils/logger");
const {
  normalizeSlug,
  isValidSlug,
  isReservedSlug,
  invalidateTenantCache,
} = require("../utils/tenantResolution");

const ACTIVATION_TTL_MS = 48 * 60 * 60 * 1000;
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

class OnboardingError extends Error {
  constructor(message, statusCode = 400, code = "ONBOARDING_ERROR") {
    super(message);
    this.name = "OnboardingError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildCanonicalOnboardingPayload(input = {}) {
  const slug = normalizeSlug(input.slug || "");
  const ownerEmail = String(input.ownerEmail || "")
    .trim()
    .toLowerCase()
    .normalize("NFKC");
  const ownerName = String(
    input.ownerName || input.contact?.name || `${input.name || "Pharmacy"} Owner`
  ).trim();

  const contact = {
    email: String(input.contact?.email || ownerEmail).trim().toLowerCase(),
    phone: String(input.contact?.phone || input.phone || "0000000000").trim(),
  };

  const addr = input.address || {};
  const address = {
    street: String(addr.street || "Main Street").trim(),
    city: String(addr.city || "Mumbai").trim(),
    state: String(addr.state || "Maharashtra").trim(),
    zipCode: String(addr.zipCode || "400001").trim(),
    country: String(addr.country || "India").trim(),
  };

  return {
    name: String(input.name || "").trim(),
    slug,
    legalBusinessName: input.legalBusinessName ? String(input.legalBusinessName).trim() : undefined,
    drugLicenseNumber: String(input.drugLicenseNumber || "").trim(),
    gstin: input.gstin ? String(input.gstin).trim().toUpperCase() : undefined,
    ownerEmail,
    ownerName,
    linkExistingOwner: Boolean(input.linkExistingOwner),
    status: input.status === "pending_verification" ? "pending_verification" : "active",
    contact,
    address,
    branding: input.branding || undefined,
    settings: input.settings || undefined,
  };
}

function mintActivationToken() {
  const rawToken = crypto.randomBytes(32).toString("hex");
  const hashedToken = crypto.createHash("sha256").update(rawToken).digest("hex");
  const expiresAt = new Date(Date.now() + ACTIVATION_TTL_MS);
  return { rawToken, hashedToken, expiresAt };
}

async function dispatchOwnerActivationEmail({ email, ownerName, storeName, storeSlug, rawToken }) {
  const clientUrl = process.env.CLIENT_URL || "http://localhost:5173";
  const activationUrl = `${clientUrl}/activate-owner/${rawToken}`;
  const safeStore = escapeHtml(storeName);
  const safeOwner = escapeHtml(ownerName);

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
      <div style="background: #10283F; padding: 24px; border-radius: 12px 12px 0 0; text-align: center;">
        <h1 style="color: #FFFFFF; margin: 0; font-size: 22px;">Veyora Manage</h1>
        <p style="color: #99F6E4; margin: 6px 0 0; font-size: 13px;">Pharmacy, Connected. · Owner Onboarding</p>
      </div>
      <div style="background: #F8FAFC; padding: 28px; border-radius: 0 0 12px 12px; border: 1px solid #E2E8F0;">
        <h2 style="color: #0F172A; margin-top: 0;">Activate your pharmacy workspace</h2>
        <p style="color: #475569;">Hello ${safeOwner},</p>
        <p style="color: #475569;">
          Your pharmacy workspace <strong>${safeStore}</strong> (<code style="background:#E2E8F0;padding:2px 6px;border-radius:4px;">${escapeHtml(storeSlug)}</code>) has been provisioned on Veyora.
          Use the single-use activation link below within <strong>48 hours</strong> to set your password and activate owner access:
        </p>
        <div style="text-align: center; margin: 28px 0;">
          <a href="${activationUrl}" style="background: #0D9488; color: #FFFFFF; padding: 13px 26px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 15px;">
            Activate Owner Account
          </a>
        </div>
        <p style="color: #64748B; font-size: 12px; word-break: break-all;">${activationUrl}</p>
      </div>
    </div>
  `;

  try {
    await sendEmail({
      to: email,
      subject: `Activate your Veyora pharmacy workspace — ${storeName}`,
      html,
      fromName: "Veyora",
    });
    return true;
  } catch (err) {
    logger.warn("Owner activation email could not be delivered immediately", {
      storeSlug,
      error: err.message,
    });
    return false;
  }
}

function isTransactionUnsupportedError(err) {
  if (!err) return false;
  return (
    err.code === 20 ||
    err.codeName === "IllegalOperation" ||
    /Transaction numbers are only allowed/i.test(err.message || "")
  );
}

async function runAtomicOnboardingWork(fn) {
  const session = await mongoose.startSession();
  try {
    let txResult;
    await session.withTransaction(async () => {
      txResult = await fn(session);
    });
    return txResult;
  } catch (err) {
    if (isTransactionUnsupportedError(err)) {
      throw new OnboardingError(
        "Atomic pharmacy onboarding requires MongoDB replica-set transactions; standalone non-transactional provisioning is disabled to prevent partial records.",
        503,
        "ATOMIC_TRANSACTION_REQUIRED"
      );
    }
    if (err && err.code === 112) {
      throw new OnboardingError(
        "Concurrent onboarding conflict detected. Please retry safely.",
        409,
        "CONCURRENT_ONBOARDING_CONFLICT"
      );
    }
    throw err;
  } finally {
    await session.endSession();
  }
}

async function onboardPharmacy({ rawInput, actorUser, idempotencyKey, requestId }) {
  const payload = buildCanonicalOnboardingPayload(rawInput);

  if (!payload.name || !payload.slug || !payload.drugLicenseNumber || !payload.ownerEmail) {
    throw new OnboardingError(
      "Name, slug, drugLicenseNumber, and ownerEmail are required",
      400,
      "MISSING_FIELDS"
    );
  }
  if (isReservedSlug(payload.slug)) {
    throw new OnboardingError(
      `Reserved slug '${payload.slug}' cannot be used for a pharmacy tenant`,
      400,
      "RESERVED_TENANT_SLUG"
    );
  }
  if (!isValidSlug(payload.slug)) {
    throw new OnboardingError(
      `Invalid pharmacy slug '${payload.slug}'`,
      400,
      "INVALID_TENANT_SLUG"
    );
  }

  const operation = "POST:/api/platform/stores";
  const reqHash = hashPayload({
    ...payload,
    idempotencyKey: undefined,
  });

  // 1. Optional platform onboarding idempotency gate
  let idempRecord = null;
  if (idempotencyKey) {
    const existingKey = await PlatformIdempotency.findOne({
      key: idempotencyKey,
      actorId: actorUser._id,
      operation,
    });

    if (existingKey) {
      if (existingKey.payloadHash !== reqHash) {
        throw new OnboardingError(
          "Idempotency-Key was already used with a different onboarding payload.",
          422,
          "IDEMPOTENCY_CONFLICT"
        );
      }
      if (existingKey.status === "completed") {
        return {
          replayed: true,
          statusCode: existingKey.statusCode || 201,
          body: existingKey.responseBody,
        };
      }
      if (existingKey.status === "processing") {
        throw new OnboardingError(
          "An onboarding request with this Idempotency-Key is currently processing.",
          409,
          "IDEMPOTENCY_IN_PROGRESS"
        );
      }
      await PlatformIdempotency.deleteOne({ _id: existingKey._id });
    }

    try {
      idempRecord = await PlatformIdempotency.create({
        key: idempotencyKey,
        actorId: actorUser._id,
        operation,
        payloadHash: reqHash,
        status: "processing",
        expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS),
      });
    } catch (dupErr) {
      if (dupErr.code === 11000) {
        throw new OnboardingError(
          "Duplicate onboarding submission with the same Idempotency-Key.",
          409,
          "IDEMPOTENCY_IN_PROGRESS"
        );
      }
      throw dupErr;
    }
  }

  let provisioned;

  try {
    provisioned = await runAtomicOnboardingWork(async (session) => {
      const findOpts = { session };

      const slugTaken = await Store.findOne({ slug: payload.slug }, null, findOpts);
      if (slugTaken) {
        throw new OnboardingError(
          `Pharmacy slug "${payload.slug}" is already in use`,
          409,
          "SLUG_EXISTS"
        );
      }

      let ownerUser = await User.findOne({ email: payload.ownerEmail }, null, findOpts);
      let createdNewOwner = false;
      let txActivationToken = null;
      let txActivationExpiresAt = null;

      if (ownerUser) {
        if (!ownerUser.isActive || ownerUser.role === "customer" || ownerUser.isSuperAdmin) {
          throw new OnboardingError(
            "An incompatible or inactive account already exists with this owner email.",
            409,
            "OWNER_EMAIL_CONFLICT"
          );
        }
        if (!payload.linkExistingOwner) {
          throw new OnboardingError(
            `An owner or staff account already exists for '${payload.ownerEmail}'. Confirm linkExistingOwner to assign another pharmacy.`,
            409,
            "OWNER_ALREADY_EXISTS"
          );
        }
      } else {
        const provisionalPassword = crypto.randomBytes(32).toString("hex") + "!Aa1";
        const { rawToken, hashedToken, expiresAt } = mintActivationToken();
        txActivationToken = rawToken;
        txActivationExpiresAt = expiresAt;

        const createOwnerPayload = {
          name: payload.ownerName,
          email: payload.ownerEmail,
          password: provisionalPassword,
          role: "owner",
          phone: payload.contact.phone,
          companyName: payload.legalBusinessName || payload.name,
          licenseNumber: payload.drugLicenseNumber,
          isActive: true,
          isEmailVerified: false,
          resetPasswordToken: hashedToken,
          resetPasswordExpire: expiresAt,
        };

        const createdUsers = await User.create([createOwnerPayload], { session });
        ownerUser = createdUsers[0];
        createdNewOwner = true;
      }

      const createStorePayload = {
        name: payload.name,
        slug: payload.slug,
        legalBusinessName: payload.legalBusinessName,
        drugLicenseNumber: payload.drugLicenseNumber,
        gstin: payload.gstin,
        owner: ownerUser._id,
        contact: payload.contact,
        address: payload.address,
        branding: payload.branding,
        settings: payload.settings,
        status: payload.status,
        isTenantOne: false,
      };

      const createdStores = await Store.create([createStorePayload], { session });
      const store = createdStores[0];

      const createdMemberships = await StoreMembership.create(
        [
          {
            store: store._id,
            user: ownerUser._id,
            role: "owner",
            permissions: [...StoreMembership.ALLOWED_PERMISSIONS],
            status: "active",
            invitedBy: actorUser._id,
          },
        ],
        { session }
      );
      const membership = createdMemberships[0];

      await PlatformAuditLog.create(
        [
          {
            actor: actorUser._id,
            actorRole: "superadmin",
            action: "STORE_ONBOARDED",
            targetStore: store._id,
            targetUser: ownerUser._id,
            requestId,
            details: {
              slug: store.slug,
              status: store.status,
              createdNewOwner,
              activationRequired: createdNewOwner,
            },
          },
        ],
        { session }
      );

      return {
        store,
        membership,
        ownerUser,
        createdNewOwner,
        rawActivationToken: txActivationToken,
        activationExpiresAt: txActivationExpiresAt,
      };
    });
  } catch (err) {
    if (idempRecord) {
      await PlatformIdempotency.deleteOne({ _id: idempRecord._id }).catch(() => {});
    }
    if (err && err.code === 11000) {
      const keyName = Object.keys(err.keyPattern || err.keyValue || {})[0] || "";
      const errMsg = err.message || "";
      if (keyName === "slug" || /\bslug_1\b/i.test(errMsg)) {
        throw new OnboardingError(
          `Pharmacy slug "${payload.slug}" is already in use`,
          409,
          "SLUG_EXISTS"
        );
      }
      if (keyName === "email" || /\bemail_1\b/i.test(errMsg)) {
        throw new OnboardingError(
          `An account with email '${payload.ownerEmail}' already exists`,
          409,
          "OWNER_ALREADY_EXISTS"
        );
      }
    }
    throw err;
  }

  invalidateTenantCache(provisioned.store._id);
  invalidateTenantCache(provisioned.store.slug);

  let activationEmailSent = false;
  if (provisioned.rawActivationToken) {
    activationEmailSent = await dispatchOwnerActivationEmail({
      email: provisioned.ownerUser.email,
      ownerName: provisioned.ownerUser.name,
      storeName: provisioned.store.name,
      storeSlug: provisioned.store.slug,
      rawToken: provisioned.rawActivationToken,
    });
  }

  logger.info("New clean pharmacy store onboarded by Super Admin", {
    storeId: provisioned.store._id,
    slug: provisioned.store.slug,
    status: provisioned.store.status,
    ownerId: provisioned.ownerUser._id,
    activationRequired: provisioned.createdNewOwner,
    activationEmailSent,
    adminId: actorUser._id,
    requestId,
  });

  const responseBody = {
    success: true,
    store: provisioned.store.toObject ? provisioned.store.toObject() : provisioned.store,
    membership: {
      _id: provisioned.membership._id,
      role: provisioned.membership.role,
      status: provisioned.membership.status,
      permissions: provisioned.membership.permissions,
    },
    owner: {
      _id: provisioned.ownerUser._id,
      name: provisioned.ownerUser.name,
      email: provisioned.ownerUser.email,
      isEmailVerified: provisioned.ownerUser.isEmailVerified,
      activationRequired: provisioned.createdNewOwner,
    },
    activationEmailSent,
    ...(provisioned.activationExpiresAt
      ? { activationExpiresAt: provisioned.activationExpiresAt.toISOString() }
      : {}),
  };

  if (idempRecord) {
    await PlatformIdempotency.updateOne(
      { _id: idempRecord._id },
      {
        $set: {
          status: "completed",
          statusCode: 201,
          responseBody,
        },
      }
    );
  }

  return {
    replayed: false,
    statusCode: 201,
    body: responseBody,
  };
}

module.exports = {
  OnboardingError,
  mintActivationToken,
  dispatchOwnerActivationEmail,
  onboardPharmacy,
};
