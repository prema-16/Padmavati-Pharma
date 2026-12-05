import { imgUrl } from "../services/imageHelper";
import { useState, useEffect, useCallback } from "react";
import { useParams, Link } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { FaStar, FaCartPlus, FaIndustry, FaPills, FaChevronRight, FaHeart, FaRegHeart } from "react-icons/fa";
import api from "../services/api";
import { addToCart } from "../redux/slices/cartSlice";
import Spinner from "../components/common/Spinner";
import EmptyState from "../components/common/EmptyState";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useTenantBrand } from "../context/TenantBrandContext";
import toast from "react-hot-toast";

export default function ProductDetail() {
  const { id } = useParams();
  const { platform, tenant } = useTenantBrand();
  const dispatch = useDispatch();
  const { user } = useSelector((s) => s.auth);
  const [product, setProduct] = useState(null);
  const [reviews, setReviews] = useState([]);
  const [qty, setQty] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [inWishlist, setInWishlist] = useState(false);
  const [wishlistBusy, setWishlistBusy] = useState(false);
  const [review, setReview] = useState({ rating: 0, comment: "" });
  const [submitting, setSubmitting] = useState(false);

  useDocumentTitle(product?.name || "Product Details", "store");

  const loadProduct = useCallback(() => {
    setLoading(true);
    setError("");
    Promise.all([
      api.get(`/products/${id}`),
      api.get(`/reviews/${id}`).catch(() => ({ data: { reviews: [] } })),
    ])
      .then(([pr, rr]) => {
        setProduct(pr.data.product);
        setReviews(rr.data.reviews || []);
        setQty(Math.max(1, pr.data.product?.minOrderQuantity || 1));
      })
      .catch((err) => {
        if (err.response?.status !== 404) {
          setError(err.response?.data?.message || "Failed to load product details.");
        }
        setProduct(null);
      })
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    loadProduct();
  }, [loadProduct]);

  useEffect(() => {
    if (user?.role !== "customer") {
      setInWishlist(false);
      return;
    }
    api
      .get("/wishlist")
      .then((r) => setInWishlist((r.data.products || []).some((p) => p._id === id)))
      .catch(() => {});
  }, [user, id]);

  const handleAdd = () => {
    if (!user) return toast.error("Please login to add to cart");
    if (user.role !== "customer") return toast.error("Only buyer accounts can add items to cart");
    dispatch(addToCart({ productId: id, quantity: qty }));
  };

  const handleWishlist = async () => {
    if (!user || user.role !== "customer") return toast.error("Sign in as a buyer to save items");
    setWishlistBusy(true);
    try {
      if (inWishlist) {
        await api.delete(`/wishlist/${id}`);
        setInWishlist(false);
        toast.success("Removed from wishlist");
      } else {
        await api.post(`/wishlist/${id}`);
        setInWishlist(true);
        toast.success("Saved to wishlist");
      }
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to update wishlist");
    } finally {
      setWishlistBusy(false);
    }
  };

  const handleReview = async (e) => {
    e.preventDefault();
    if (!review.rating) return toast.error("Please select a rating");
    if ((review.comment || "").trim().length < 10) {
      return toast.error("Review comment must be at least 10 characters");
    }
    setSubmitting(true);
    try {
      await api.post("/reviews", { productId: id, ...review });
      toast.success("Review submitted! Pending pharmacy approval.");
      setReview({ rating: 0, comment: "" });
    } catch (err) {
      const msg =
        err.response?.data?.errors?.[0]?.message ||
        err.response?.data?.message ||
        "Failed to submit review";
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <Spinner />;
  if (error || !product) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-12">
        <EmptyState
          icon={FaPills}
          suiteTag={tenant.isConfigured ? tenant.name : platform.suite.store.name}
          title={error ? "Unable to load product" : "Product not found"}
          description={error || "This medicine SKU may have been archived or removed from the catalog."}
          action={
            error ? (
              <button onClick={loadProduct} className="btn-primary">Retry</button>
            ) : (
              <Link to="/products" className="btn-outline">
                Back to Catalog
              </Link>
            )
          }
        />
      </div>
    );
  }

  const saving = (product.mrp || 0) - (product.distributorPrice || 0);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10">
      {/* Breadcrumb */}
      <nav className="flex items-center gap-2 text-xs font-medium text-slate-500 mb-6 min-h-0">
        <Link to="/products" className="hover:text-primary transition-colors min-h-0">
          Catalog
        </Link>
        <FaChevronRight className="text-[10px] text-slate-300" />
        {product.category?.name && (
          <>
            <Link
              to={`/products?category=${product.category._id}`}
              className="hover:text-primary transition-colors min-h-0"
            >
              {product.category.name}
            </Link>
            <FaChevronRight className="text-[10px] text-slate-300" />
          </>
        )}
        <span className="text-slate-900 font-semibold truncate">{product.name}</span>
      </nav>

      {/* Main Split */}
      <div className="grid md:grid-cols-2 gap-8 lg:gap-12 mb-14">
        {/* Image Frame */}
        <div className="card bg-slate-50/70 p-6 sm:p-8 flex items-center justify-center min-h-[280px] sm:min-h-[380px]">
          {product.image ? (
            <img
              src={imgUrl(product.image)}
              alt={product.name}
              className="max-w-full max-h-96 w-auto h-auto object-contain"
            />
          ) : (
            <div className="flex flex-col items-center gap-3 text-slate-300">
              <FaPills className="text-6xl" />
              <span className="text-xs font-medium text-slate-400">No product photo</span>
            </div>
          )}
        </div>

        {/* Info & Ordering */}
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-4">
            {product.category?.name && (
              <span className="badge-primary">{product.category.name}</span>
            )}
            {product.prescriptionRequired && (
              <span className="badge-danger">Prescription Required</span>
            )}
            <span
              className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-md border ${
                product.stock > 0
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200/80"
                  : "bg-slate-100 text-slate-600 border-slate-200"
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  product.stock > 0 ? "bg-emerald-500" : "bg-slate-400"
                }`}
              />
              {product.stock > 0 ? "In Stock" : "Out of Stock"}
            </span>
          </div>

          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight mb-2">
            {product.name}
          </h1>
          <p className="flex items-center gap-2 text-sm text-slate-600 font-medium mb-4">
            <FaIndustry className="text-secondary text-xs" />
            {product.manufacturer}
          </p>

          <div className="flex items-center gap-2 mb-6">
            <div className="flex items-center gap-0.5">
              {[...Array(5)].map((_, i) => (
                <FaStar
                  key={i}
                  className={`text-sm ${
                    i < Math.round(product.averageRating || 0) ? "text-amber-400" : "text-slate-200"
                  }`}
                />
              ))}
            </div>
            <span className="text-xs font-medium text-slate-500 tabular-nums">
              {product.averageRating || 0} ({product.numReviews || 0} reviews)
            </span>
          </div>

          {/* Wholesale Price Box */}
          <div className="card bg-primary-light/60 border-primary/15 p-5 mb-6">
            <div className="flex items-baseline flex-wrap gap-3 tabular-nums">
              <span className="text-3xl font-bold text-primary">
                ₹{product.distributorPrice}
              </span>
              <span className="text-slate-500 text-sm line-through">MRP ₹{product.mrp}</span>
              {saving > 0 && (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                  Save ₹{saving.toFixed(0)}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-1.5">
              GST {product.gstPercentage ?? 12}% applicable · Compliant wholesale pricing
            </p>
          </div>

          {/* Compliance Specs */}
          <div className="grid grid-cols-2 gap-3 mb-6">
            {[
              ["Batch No.", product.batchNumber || "N/A"],
              [
                "Expiry",
                product.expiryDate
                  ? new Date(product.expiryDate).toLocaleDateString("en-IN", {
                      month: "short",
                      year: "numeric",
                    })
                  : "N/A",
              ],
              ["Stock", `${product.stock} units`],
              ["Min. Order", `${product.minOrderQuantity || 1} unit(s)`],
            ].map(([label, val]) => (
              <div
                key={label}
                className="bg-slate-50 border border-slate-200/80 rounded-lg p-3"
              >
                <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-0.5">
                  {label}
                </p>
                <p className="font-semibold text-sm text-slate-900 tabular-nums">{val}</p>
              </div>
            ))}
          </div>

          {product.description && (
            <p className="text-slate-600 text-sm leading-7 mb-4">{product.description}</p>
          )}

          {(product.medicalUsage || product.dosage) && (
            <div className="grid sm:grid-cols-2 gap-3 mb-6">
              {product.medicalUsage && (
                <div className="bg-slate-50 border border-slate-200/80 rounded-lg p-3">
                  <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-0.5">Medical Usage</p>
                  <p className="text-xs text-slate-700 leading-relaxed">{product.medicalUsage}</p>
                </div>
              )}
              {product.dosage && (
                <div className="bg-slate-50 border border-slate-200/80 rounded-lg p-3">
                  <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-0.5">Dosage Form</p>
                  <p className="text-xs text-slate-700 leading-relaxed">{product.dosage}</p>
                </div>
              )}
            </div>
          )}

          {user?.role === "customer" && (
            <div className="flex flex-wrap items-center gap-3">
              {product.stock > 0 && (
                <>
                  <div className="flex items-center border border-slate-300 bg-white rounded-lg overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setQty((q) => Math.max(1, q - 1))}
                      className="px-3.5 py-2.5 font-bold text-slate-600 hover:bg-slate-100 transition-colors"
                    >
                      −
                    </button>
                    <input
                      type="number"
                      value={qty}
                      onChange={(e) =>
                        setQty(Math.max(1, Math.min(product.stock, Number(e.target.value) || 1)))
                      }
                      className="w-14 text-center font-bold text-sm text-slate-900 border-none outline-none py-2.5 tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() => setQty((q) => Math.min(product.stock, q + 1))}
                      className="px-3.5 py-2.5 font-bold text-slate-600 hover:bg-slate-100 transition-colors"
                    >
                      +
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={handleAdd}
                    className="btn-storefront flex-1 py-3 text-sm sm:text-base"
                  >
                    <FaCartPlus /> Add to Cart
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={handleWishlist}
                disabled={wishlistBusy}
                className={`px-4 py-3 rounded-lg border text-sm font-semibold inline-flex items-center gap-2 transition-colors ${
                  inWishlist
                    ? "border-red-200 bg-red-50 text-red-600"
                    : "border-slate-300 bg-white text-slate-700 hover:border-primary"
                }`}
              >
                {inWishlist ? <FaHeart /> : <FaRegHeart />}
                <span>{inWishlist ? "Saved" : "Wishlist"}</span>
              </button>
            </div>
          )}

          {!user && (
            <Link to="/login" className="btn-primary py-3 w-full text-center">
              Login to Order
            </Link>
          )}
        </div>
      </div>

      {/* Reviews */}
      <div className="border-t border-slate-200 pt-10">
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-xl font-bold text-slate-900">Buyer Reviews</h2>
          <span className="text-xs font-semibold text-slate-500 tabular-nums">
            {reviews.length} published
          </span>
        </div>

        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <div className={user?.role === "customer" ? "lg:col-span-7" : "lg:col-span-12"}>
            {reviews.length === 0 ? (
              <div className="card p-6 text-sm text-slate-500">No buyer reviews published yet.</div>
            ) : (
              <div className="space-y-3">
                {reviews.map((r) => (
                  <div key={r._id} className="card p-5">
                    <div className="flex items-center justify-between mb-2">
                      <div>
                        <p className="font-semibold text-sm text-slate-900">
                          {r.user?.name || "Verified Buyer"}
                        </p>
                        <div className="flex gap-0.5 mt-1">
                          {[...Array(5)].map((_, i) => (
                            <FaStar
                              key={i}
                              className={`text-xs ${
                                i < r.rating ? "text-amber-400" : "text-slate-200"
                              }`}
                            />
                          ))}
                        </div>
                      </div>
                      <span className="text-xs text-slate-400 tabular-nums">
                        {new Date(r.createdAt).toLocaleDateString("en-IN")}
                      </span>
                    </div>
                    <p className="text-slate-600 text-sm leading-relaxed">{r.comment}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {user?.role === "customer" && (
            <div className="lg:col-span-5 card p-6">
              <h3 className="font-bold text-slate-900 mb-4">Write a Review</h3>
              <form onSubmit={handleReview} className="space-y-4">
                <div>
                  <label className="label">Rating</label>
                  <div className="flex gap-1.5">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setReview((r) => ({ ...r, rating: n }))}
                        className={`min-h-0 p-1 text-2xl transition-colors ${
                          n <= review.rating
                            ? "text-amber-400"
                            : "text-slate-300 hover:text-amber-300"
                        }`}
                        aria-label={`Rate ${n} stars`}
                      >
                        ★
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="label">Comment</label>
                  <textarea
                    value={review.comment}
                    onChange={(e) => setReview((r) => ({ ...r, comment: e.target.value }))}
                    className="input"
                    rows="3"
                    placeholder="Share batch quality, packaging, or delivery feedback..."
                    required
                    minLength="10"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="btn-storefront w-full disabled:opacity-60"
                >
                  {submitting ? "Submitting..." : "Submit Review"}
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
