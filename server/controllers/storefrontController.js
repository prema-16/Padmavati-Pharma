const Store = require("../models/Store");
const ContactInquiry = require("../models/ContactInquiry");

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Public Storefront Configuration Controller
 *
 * Exposes strictly approved, non-sensitive public metadata for active
 * pharmacy tenants. Private owner credentials, internal staff info,
 * subscriptions, sequences, and platform telemetry are never included.
 */

// @GET /api/storefront/stores
exports.getPublicStores = async (req, res, next) => {
  try {
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    const query = { status: "active", deletedAt: null };
    if (search) {
      const rx = new RegExp(escapeRegex(search), "i");
      query.$or = [{ name: rx }, { slug: rx }, { "address.city": rx }];
    }

    const stores = await Store.find(query)
      .select("name slug branding.logo branding.primaryColor branding.secondaryColor branding.tagline address.city address.state")
      .sort("name")
      .limit(50)
      .lean();

    res.json({
      success: true,
      stores: stores.map((s) => ({
        name: s.name,
        slug: s.slug,
        branding: {
          logo: s.branding?.logo || "",
          primaryColor: s.branding?.primaryColor || "#10283F",
          secondaryColor: s.branding?.secondaryColor || "#0D9488",
          tagline: s.branding?.tagline || "",
        },
        address: {
          city: s.address?.city || "",
          state: s.address?.state || "",
        },
      })),
    });
  } catch (err) {
    next(err);
  }
};

// @POST /api/storefront/inquiries
exports.submitInquiry = async (req, res, next) => {
  try {
    const inquiry = await ContactInquiry.create({
      store: req.storeId || null,
      name: String(req.body.name || "").trim(),
      email: String(req.body.email || "").trim().toLowerCase(),
      phone: req.body.phone ? String(req.body.phone).trim() : "",
      company: req.body.company ? String(req.body.company).trim() : "",
      subject: String(req.body.subject || "").trim(),
      message: String(req.body.message || "").trim(),
    });

    res.status(201).json({
      success: true,
      inquiryId: inquiry._id,
      message: "Inquiry received cleanly.",
    });
  } catch (err) {
    next(err);
  }
};

// @GET /api/storefront/config
// @GET /api/stores/:storeSlug/config
exports.getPublicConfig = async (req, res) => {
  const store = req.store;

  return res.json({
    success: true,
    store: {
      name: store.name,
      slug: store.slug,
      status: store.status,
      legalBusinessName: store.legalBusinessName || "",
      drugLicenseNumber: store.drugLicenseNumber || "",
      branding: {
        logo: store.branding?.logo || "",
        favicon: store.branding?.favicon || "",
        primaryColor: store.branding?.primaryColor || "#10283F",
        secondaryColor: store.branding?.secondaryColor || "#0D9488",
        tagline: store.branding?.tagline || "",
      },
      contact: {
        email: store.contact?.email || "",
        phone: store.contact?.phone || "",
      },
      address: store.address
        ? {
            street: store.address.street || "",
            city: store.address.city || "",
            state: store.address.state || "",
            zipCode: store.address.zipCode || "",
            country: store.address.country || "",
          }
        : undefined,
      settings: {
        currency: store.settings?.currency || "INR",
        minOrderAmount: store.settings?.minOrderAmount || 0,
      },
    },
  });
};
