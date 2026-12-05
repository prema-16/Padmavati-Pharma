import { useEffect, useState, useCallback } from "react";
import { FaPalette, FaSave, FaStore, FaCheckCircle } from "react-icons/fa";
import api from "../../services/api";
import toast from "react-hot-toast";
import Spinner from "../../components/common/Spinner";
import EmptyState from "../../components/common/EmptyState";
import PageHeader from "../../components/ui/PageHeader";
import { useTenantBrand } from "../../context/TenantBrandContext";
import { sanitizeBrandColor } from "../../utils/tenantBrand";

export default function AdminSettings() {
  const { refreshTenantConfig } = useTenantBrand();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [storeSlug, setStoreSlug] = useState("");
  const [drugLicense, setDrugLicense] = useState("");
  const [form, setForm] = useState({
    name: "",
    legalBusinessName: "",
    gstin: "",
    contact: { email: "", phone: "" },
    address: { street: "", city: "", state: "", zipCode: "", country: "India" },
    branding: {
      primaryColor: "#10283F",
      secondaryColor: "#0D9488",
      logo: "",
      favicon: "",
      tagline: "",
    },
    settings: {
      currency: "INR",
      minOrderAmount: 0,
      orderNumberPrefix: "ORD",
    },
  });

  const loadSettings = useCallback(() => {
    setLoading(true);
    setLoadError("");
    api
      .get("/admin/settings")
      .then((res) => {
        const s = res.data?.store;
        if (!s) return;
        setStoreSlug(s.slug || "");
        setDrugLicense(s.drugLicenseNumber || "");
        setForm({
          name: s.name || "",
          legalBusinessName: s.legalBusinessName || "",
          gstin: s.gstin || "",
          contact: {
            email: s.contact?.email || "",
            phone: s.contact?.phone || "",
          },
          address: {
            street: s.address?.street || "",
            city: s.address?.city || "",
            state: s.address?.state || "",
            zipCode: s.address?.zipCode || "",
            country: s.address?.country || "India",
          },
          branding: {
            primaryColor: s.branding?.primaryColor || "#10283F",
            secondaryColor: s.branding?.secondaryColor || "#0D9488",
            logo: s.branding?.logo || "",
            favicon: s.branding?.favicon || "",
            tagline: s.branding?.tagline || "",
          },
          settings: {
            currency: s.settings?.currency || "INR",
            minOrderAmount: s.settings?.minOrderAmount ?? 0,
            orderNumberPrefix: s.settings?.orderNumberPrefix || "ORD",
          },
        });
      })
      .catch((err) => {
        const msg = err.response?.data?.message || "Failed to load store settings";
        setLoadError(msg);
        toast.error(msg);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!/^#[0-9a-fA-F]{6}$/.test((form.branding.primaryColor || "").trim())) {
      toast.error("Primary hex color must be a valid 6-digit hex code (e.g. #10283F).");
      return;
    }
    if (!/^#[0-9a-fA-F]{6}$/.test((form.branding.secondaryColor || "").trim())) {
      toast.error("Accent hex color must be a valid 6-digit hex code (e.g. #0D9488).");
      return;
    }
    if (!/^[A-Z0-9]{2,6}$/.test((form.settings.orderNumberPrefix || "").trim().toUpperCase())) {
      toast.error("Order prefix must be 2–6 alphanumeric characters.");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...form,
        settings: {
          ...form.settings,
          minOrderAmount: Number(form.settings.minOrderAmount || 0),
        },
      };
      const res = await api.put("/admin/settings", payload);
      const updatedSlug = res.data?.store?.slug || storeSlug;
      if (updatedSlug) {
        refreshTenantConfig(updatedSlug);
      }
      toast.success("Storefront branding and settings saved");
    } catch (err) {
      const msg =
        err.response?.data?.errors?.[0]?.message ||
        err.response?.data?.message ||
        "Could not save settings";
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <Spinner size="lg" label="Loading storefront settings..." />;
  }
  if (loadError) {
    return (
      <div className="card">
        <EmptyState
          icon={FaStore}
          title="Settings Unavailable"
          description={loadError}
          action={<button type="button" onClick={loadSettings} className="btn-primary">Retry</button>}
        />
      </div>
    );
  }

  const previewPrimary = sanitizeBrandColor(form.branding.primaryColor, "#10283F");
  const previewSecondary = sanitizeBrandColor(form.branding.secondaryColor, "#0D9488");

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={storeSlug ? `Tenant: ${storeSlug}` : "Storefront"}
        title="Branding & Store Settings"
        subtitle="Customize this pharmacy's storefront theme, contact profile, and checkout defaults independently."
      />

      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Identity & Contact */}
          <div className="lg:col-span-2 card p-6 space-y-5">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <FaStore className="text-secondary" />
              <h2 className="font-bold text-slate-900">Pharmacy Profile & Contact</h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="label">Storefront Display Name</label>
                <input
                  type="text"
                  className="input"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  required
                />
              </div>
              <div>
                <label className="label">Legal Business Name</label>
                <input
                  type="text"
                  className="input"
                  value={form.legalBusinessName}
                  onChange={(e) => setForm({ ...form, legalBusinessName: e.target.value })}
                />
              </div>
              <div>
                <label className="label">Drug License Number</label>
                <input type="text" className="input bg-slate-50 text-slate-500" value={drugLicense} disabled />
              </div>
              <div>
                <label className="label">GSTIN (Optional)</label>
                <input
                  type="text"
                  className="input uppercase"
                  value={form.gstin}
                  onChange={(e) => setForm({ ...form, gstin: e.target.value })}
                  placeholder="27AABCA1234A1Z5"
                />
              </div>
              <div>
                <label className="label">Storefront Contact Email</label>
                <input
                  type="email"
                  className="input"
                  value={form.contact.email}
                  onChange={(e) =>
                    setForm({ ...form, contact: { ...form.contact, email: e.target.value } })
                  }
                  required
                />
              </div>
              <div>
                <label className="label">Support Phone</label>
                <input
                  type="text"
                  className="input"
                  value={form.contact.phone}
                  onChange={(e) =>
                    setForm({ ...form, contact: { ...form.contact, phone: e.target.value } })
                  }
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div className="sm:col-span-2">
                <label className="label">Street Address</label>
                <input
                  type="text"
                  className="input"
                  value={form.address.street}
                  onChange={(e) =>
                    setForm({ ...form, address: { ...form.address, street: e.target.value } })
                  }
                  required
                />
              </div>
              <div>
                <label className="label">City</label>
                <input
                  type="text"
                  className="input"
                  value={form.address.city}
                  onChange={(e) =>
                    setForm({ ...form, address: { ...form.address, city: e.target.value } })
                  }
                  required
                />
              </div>
              <div>
                <label className="label">State</label>
                <input
                  type="text"
                  className="input"
                  value={form.address.state}
                  onChange={(e) =>
                    setForm({ ...form, address: { ...form.address, state: e.target.value } })
                  }
                  required
                />
              </div>
              <div>
                <label className="label">Postal / ZIP Code</label>
                <input
                  type="text"
                  className="input"
                  value={form.address.zipCode}
                  onChange={(e) =>
                    setForm({ ...form, address: { ...form.address, zipCode: e.target.value } })
                  }
                  required
                />
              </div>
              <div>
                <label className="label">Country</label>
                <input
                  type="text"
                  className="input"
                  value={form.address.country}
                  onChange={(e) =>
                    setForm({ ...form, address: { ...form.address, country: e.target.value } })
                  }
                />
              </div>
            </div>
          </div>

          {/* Visual Theme Preview */}
          <div className="card p-6 space-y-5">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <FaPalette className="text-secondary" />
              <h2 className="font-bold text-slate-900">Storefront Branding</h2>
            </div>

            <div
              className="rounded-xl p-4 text-white shadow-saas-sm"
              style={{ backgroundColor: previewPrimary }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-sm truncate">{form.name || "Pharmacy Name"}</span>
                <span
                  className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                  style={{ backgroundColor: previewSecondary }}
                >
                  Live Palette
                </span>
              </div>
              <p className="text-xs text-white/80 mt-1 line-clamp-2">
                {form.branding.tagline || "Verified wholesale pharmaceutical supply"}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Primary Hex</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={previewPrimary}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        branding: { ...form.branding, primaryColor: e.target.value },
                      })
                    }
                    className="w-10 h-10 rounded-lg border border-slate-200 cursor-pointer"
                  />
                  <input
                    type="text"
                    className="input font-mono text-xs"
                    value={form.branding.primaryColor}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        branding: { ...form.branding, primaryColor: e.target.value },
                      })
                    }
                  />
                </div>
              </div>
              <div>
                <label className="label">Accent Hex</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={previewSecondary}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        branding: { ...form.branding, secondaryColor: e.target.value },
                      })
                    }
                    className="w-10 h-10 rounded-lg border border-slate-200 cursor-pointer"
                  />
                  <input
                    type="text"
                    className="input font-mono text-xs"
                    value={form.branding.secondaryColor}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        branding: { ...form.branding, secondaryColor: e.target.value },
                      })
                    }
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="label">Storefront Tagline</label>
              <input
                type="text"
                className="input"
                maxLength={150}
                value={form.branding.tagline}
                onChange={(e) =>
                  setForm({ ...form, branding: { ...form.branding, tagline: e.target.value } })
                }
                placeholder="Authorized wholesale pharmacy distributor"
              />
            </div>

            <div>
              <label className="label">Logo URL (HTTPS or /uploads/...)</label>
              <input
                type="text"
                className="input"
                value={form.branding.logo}
                onChange={(e) =>
                  setForm({ ...form, branding: { ...form.branding, logo: e.target.value } })
                }
                placeholder="/uploads/pharmacy-logo.png"
              />
            </div>

            <div>
              <label className="label">Favicon URL</label>
              <input
                type="text"
                className="input"
                value={form.branding.favicon}
                onChange={(e) =>
                  setForm({ ...form, branding: { ...form.branding, favicon: e.target.value } })
                }
              />
            </div>
          </div>
        </div>

        {/* Storefront Checkout Defaults */}
        <div className="card p-6">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3 mb-4">
            <FaCheckCircle className="text-secondary" />
            <h2 className="font-bold text-slate-900">Storefront Order Defaults</h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="label">Currency</label>
              <select
                className="input"
                value={form.settings.currency}
                onChange={(e) =>
                  setForm({ ...form, settings: { ...form.settings, currency: e.target.value } })
                }
              >
                {["INR", "USD", "EUR", "GBP", "AED"].map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Minimum Order Amount</label>
              <input
                type="number"
                min="0"
                step="1"
                className="input"
                value={form.settings.minOrderAmount}
                onChange={(e) =>
                  setForm({
                    ...form,
                    settings: { ...form.settings, minOrderAmount: e.target.value },
                  })
                }
              />
            </div>
            <div>
              <label className="label">Order Number Prefix</label>
              <input
                type="text"
                maxLength={6}
                className="input uppercase font-mono"
                value={form.settings.orderNumberPrefix}
                onChange={(e) =>
                  setForm({
                    ...form,
                    settings: { ...form.settings, orderNumberPrefix: e.target.value.toUpperCase() },
                  })
                }
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button type="submit" disabled={saving} className="btn-primary px-6">
            <FaSave /> {saving ? "Saving..." : "Save Branding & Settings"}
          </button>
        </div>
      </form>
    </div>
  );
}
