/**
 * Public Storefront Configuration Controller
 *
 * Exposes strictly approved, non-sensitive public metadata for the resolved
 * active pharmacy tenant. Private owner credentials, internal staff info,
 * subscriptions, sequences, and platform telemetry are never included.
 */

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
