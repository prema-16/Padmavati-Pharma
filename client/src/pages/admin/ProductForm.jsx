import { imgUrl } from "../../services/imageHelper";
import { useState, useEffect, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { FaImage, FaSave, FaPlus } from "react-icons/fa";
import api from "../../services/api";
import Spinner from "../../components/common/Spinner";
import EmptyState from "../../components/common/EmptyState";
import PageHeader from "../../components/ui/PageHeader";
import toast from "react-hot-toast";
import { useDocumentTitle } from "../../hooks/useDocumentTitle";

export default function ProductForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const isEdit = !!id;
  useDocumentTitle(isEdit ? "Edit Product" : "Add Product", "manage");

  const [loading, setLoading] = useState(isEdit);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [categories, setCategories] = useState([]);
  const [preview, setPreview] = useState(null);
  const objectUrlRef = useRef(null);
  const [form, setForm] = useState({
    name: "",
    description: "",
    category: "",
    manufacturer: "",
    batchNumber: "",
    medicalUsage: "",
    dosage: "",
    expiryDate: "",
    mrp: "",
    distributorPrice: "",
    gstPercentage: "12",
    stock: "",
    minOrderQuantity: "1",
    prescriptionRequired: false,
    discount: "0",
    isActive: true,
  });
  const [imageFile, setImageFile] = useState(null);

  useEffect(() => {
    api
      .get("/categories/all")
      .then((r) => setCategories(r.data.categories || []))
      .catch((err) => {
        toast.error(err.response?.data?.message || "Failed to load categories");
      });
  }, []);

  useEffect(() => {
    return () => {
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    };
  }, []);

  useEffect(() => {
    if (!isEdit) return;
    setLoadError("");
    api
      .get(`/products/${id}`)
      .then((r) => {
        const p = r.data.product;
        setForm({
          name: p.name || "",
          description: p.description || "",
          category: p.category?._id || "",
          manufacturer: p.manufacturer || "",
          batchNumber: p.batchNumber || "",
          medicalUsage: p.medicalUsage || "",
          dosage: p.dosage || "",
          expiryDate: p.expiryDate ? new Date(p.expiryDate).toISOString().split("T")[0] : "",
          mrp: p.mrp ?? "",
          distributorPrice: p.distributorPrice ?? "",
          gstPercentage: p.gstPercentage ?? "12",
          stock: p.stock ?? "0",
          minOrderQuantity: p.minOrderQuantity ?? "1",
          prescriptionRequired: Boolean(p.prescriptionRequired),
          discount: p.discount ?? "0",
          isActive: p.isActive !== false,
        });
        if (p.image) setPreview(imgUrl(p.image));
      })
      .catch((err) => {
        setLoadError(err.response?.data?.message || "Failed to load product details.");
      })
      .finally(() => setLoading(false));
  }, [id, isEdit]);

  const f = (k) => (e) =>
    setForm({ ...form, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

  const handleImage = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 799 * 1024) {
      toast.error("Image size must be less than 799 KB");
      e.target.value = "";
      return;
    }
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
    }
    const nextUrl = URL.createObjectURL(file);
    objectUrlRef.current = nextUrl;
    setImageFile(file);
    setPreview(nextUrl);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const mrpNum = Number(form.mrp);
    const wholesaleNum = Number(form.distributorPrice);
    const stockNum = Number(form.stock);
    if (Number.isNaN(mrpNum) || mrpNum < 0 || Number.isNaN(wholesaleNum) || wholesaleNum < 0) {
      toast.error("MRP and wholesale price must be non-negative numbers.");
      return;
    }
    if (wholesaleNum > mrpNum) {
      toast.error("Wholesale price cannot exceed MRP.");
      return;
    }
    if (!Number.isInteger(stockNum) || stockNum < 0) {
      toast.error("Stock must be a non-negative whole number.");
      return;
    }

    setSaving(true);
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => fd.append(k, v));
      if (imageFile) fd.append("image", imageFile);

      if (isEdit) {
        await api.put(`/products/${id}`, fd, { headers: { "Content-Type": "multipart/form-data" } });
      } else {
        await api.post("/products", fd, { headers: { "Content-Type": "multipart/form-data" } });
      }

      toast.success(isEdit ? "Product updated!" : "Product added!");
      navigate("/admin/products");
    } catch (err) {
      const msg =
        err.response?.data?.errors?.[0]?.message ||
        err.response?.data?.message ||
        "Failed to save product";
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <Spinner label="Loading formulation details..." />;
  if (loadError) {
    return (
      <div className="card">
        <EmptyState
          title="Unable to load product"
          description={loadError}
          action={<button type="button" onClick={() => navigate("/admin/products")} className="btn-outline">Back to Products</button>}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Catalog Editor"
        title={isEdit ? "Edit Product" : "Add Product"}
        subtitle="Configure clinical formulation details, pricing tiers, batch code, and GST rate"
        backTo="/admin/products"
        backLabel="Back to Products"
      />

      <form onSubmit={handleSubmit}>
        <div className="grid lg:grid-cols-[1fr_340px] gap-6 items-start">
          <div className="space-y-5">
            <div className="card p-6">
              <h3 className="font-bold text-slate-900 mb-5">Basic Information</h3>
              <div className="space-y-4">
                <div>
                  <label className="label">Product Name *</label>
                  <input value={form.name} onChange={f("name")} className="input" required placeholder="e.g. Paracetamol 500mg" />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="label">Category *</label>
                    <select value={form.category} onChange={f("category")} className="input" required>
                      <option value="">Select Category</option>
                      {categories.map((c) => (
                        <option key={c._id} value={c._id}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="label">Manufacturer *</label>
                    <input value={form.manufacturer} onChange={f("manufacturer")} className="input" required />
                  </div>
                </div>
                <div>
                  <label className="label">Description *</label>
                  <textarea value={form.description} onChange={f("description")} className="input" rows="4" required />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="label">Medical Usage</label>
                    <input value={form.medicalUsage || ""} onChange={f("medicalUsage")} className="input" />
                  </div>
                  <div>
                    <label className="label">Dosage</label>
                    <input value={form.dosage || ""} onChange={f("dosage")} className="input" />
                  </div>
                </div>
              </div>
            </div>

            <div className="card p-6">
              <h3 className="font-bold text-slate-900 mb-5">Pricing, GST &amp; Inventory</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                <div>
                  <label className="label">MRP (₹) *</label>
                  <input type="number" value={form.mrp} onChange={f("mrp")} className="input tabular-nums" required min="0" step="0.01" />
                </div>
                <div>
                  <label className="label">Wholesale Price (₹) *</label>
                  <input type="number" value={form.distributorPrice} onChange={f("distributorPrice")} className="input tabular-nums" required min="0" step="0.01" />
                </div>
                <div>
                  <label className="label">GST %</label>
                  <select value={form.gstPercentage} onChange={f("gstPercentage")} className="input">
                    {[0, 5, 12, 18, 28].map((g) => (
                      <option key={g} value={g}>{g}%</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label">Stock *</label>
                  <input type="number" value={form.stock} onChange={f("stock")} className="input tabular-nums" required min="0" />
                </div>
                <div>
                  <label className="label">Min. Order Qty</label>
                  <input type="number" value={form.minOrderQuantity} onChange={f("minOrderQuantity")} className="input tabular-nums" min="1" />
                </div>
                <div>
                  <label className="label">Discount %</label>
                  <input type="number" value={form.discount} onChange={f("discount")} className="input tabular-nums" min="0" max="100" />
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-5">
            <div className="card p-6">
              <h3 className="font-bold text-slate-900 mb-4">Product Image</h3>
              <div className="w-full h-44 rounded-xl overflow-hidden bg-slate-50 border border-dashed border-slate-300 mb-3 flex items-center justify-center">
                {preview ? (
                  <img src={preview} className="w-full h-full object-contain p-2" alt="" />
                ) : (
                  <div className="text-center text-slate-400">
                    <FaImage className="text-3xl mx-auto mb-2 opacity-60" />
                    <p className="text-xs">No image selected</p>
                  </div>
                )}
              </div>
              <input type="file" accept="image/*" onChange={handleImage} className="input text-xs py-2" />
              <p className="text-[11px] text-slate-400 mt-1.5">Maximum file size: 799 KB</p>
            </div>

            <div className="card p-6">
              <h3 className="font-bold text-slate-900 mb-4">Batch &amp; Expiry</h3>
              <div className="space-y-3">
                <div>
                  <label className="label">Batch Number</label>
                  <input value={form.batchNumber} onChange={f("batchNumber")} className="input font-mono text-xs" placeholder="BATCH-2026-001" />
                </div>
                <div>
                  <label className="label">Expiry Date *</label>
                  <input type="date" value={form.expiryDate} onChange={f("expiryDate")} className="input" required />
                </div>
              </div>
            </div>

            <div className="card p-6">
              <h3 className="font-bold text-slate-900 mb-4">Regulatory &amp; Availability</h3>
              <label className="flex items-center gap-3 cursor-pointer mb-3">
                <input type="checkbox" checked={form.prescriptionRequired} onChange={f("prescriptionRequired")} className="w-4 h-4 accent-primary rounded" />
                <span className="text-sm font-medium text-slate-700">Prescription Required (Rx)</span>
              </label>
              {isEdit && (
                <label className="flex items-center gap-3 cursor-pointer">
                  <input type="checkbox" checked={form.isActive} onChange={f("isActive")} className="w-4 h-4 accent-primary rounded" />
                  <span className="text-sm font-medium text-slate-700">Product Active in Catalog</span>
                </label>
              )}
            </div>

            <button type="submit" disabled={saving} className="btn-primary w-full py-3 text-sm disabled:opacity-60">
              {isEdit ? <FaSave className="text-xs" /> : <FaPlus className="text-xs" />}
              <span>{saving ? "Saving..." : isEdit ? "Save Changes" : "Publish Product"}</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
