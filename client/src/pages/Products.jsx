import { imgUrl } from "../services/imageHelper";
import { useState, useEffect, useRef, useCallback } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { FaSearch, FaCartPlus, FaPills, FaHeart, FaRegHeart } from "react-icons/fa";
import api from "../services/api";
import { addToCart } from "../redux/slices/cartSlice";
import EmptyState from "../components/common/EmptyState";
import PageHeader from "../components/ui/PageHeader";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useTenantBrand } from "../context/TenantBrandContext";
import toast from "react-hot-toast";

const Skeleton = () => (
  <div className="card overflow-hidden">
    <div className="h-40 sm:h-44 bg-slate-100 animate-pulse" />
    <div className="p-4 space-y-2.5">
      <div className="h-3 bg-slate-100 rounded animate-pulse w-1/3" />
      <div className="h-4 bg-slate-200/80 rounded animate-pulse" />
      <div className="h-3 bg-slate-100 rounded animate-pulse w-2/3" />
      <div className="h-9 bg-slate-100 rounded-lg animate-pulse mt-3" />
    </div>
  </div>
);

export default function Products() {
  useDocumentTitle("Catalog", "store");
  const { platform, tenant } = useTenantBrand();
  const dispatch = useDispatch();
  const { user } = useSelector((s) => s.auth);
  const [searchParams] = useSearchParams();
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [wishlistIds, setWishlistIds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [addingId, setAddingId] = useState("");
  const [pagination, setPagination] = useState({});
  const [filters, setFilters] = useState({
    search: searchParams.get("search") || "",
    category: searchParams.get("category") || "",
    sort: searchParams.get("sort") || "-createdAt",
    inStock: searchParams.get("inStock") || "",
    page: 1,
  });

  const prevParams = useRef({
    search: searchParams.get("search") || "",
    category: searchParams.get("category") || "",
    sort: searchParams.get("sort") || "",
    inStock: searchParams.get("inStock") || "",
  });

  useEffect(() => {
    api.get("/categories").then((r) => setCategories(r.data.categories || [])).catch(() => {});
  }, [tenant.slug]);

  useEffect(() => {
    if (user?.role !== "customer") {
      setWishlistIds([]);
      return;
    }
    api
      .get("/wishlist")
      .then((r) => setWishlistIds((r.data.products || []).map((p) => p._id)))
      .catch(() => {});
  }, [user, tenant.slug]);

  useEffect(() => {
    const newSearch = searchParams.get("search") || "";
    const newCategory = searchParams.get("category") || "";
    const newSort = searchParams.get("sort") || "";
    const newInStock = searchParams.get("inStock") || "";

    if (
      newSearch !== prevParams.current.search ||
      newCategory !== prevParams.current.category ||
      newSort !== prevParams.current.sort ||
      newInStock !== prevParams.current.inStock
    ) {
      prevParams.current = { search: newSearch, category: newCategory, sort: newSort, inStock: newInStock };
      setFilters({
        search: newSearch,
        category: newCategory,
        sort: newSort || "-createdAt",
        inStock: newInStock,
        page: 1,
      });
    }
  }, [searchParams]);

  const loadProducts = useCallback(() => {
    setLoading(true);
    setError("");
    const params = new URLSearchParams();
    if (filters.search) params.set("search", filters.search);
    if (filters.category) params.set("category", filters.category);
    if (filters.sort) params.set("sort", filters.sort);
    if (filters.inStock === "true") params.set("inStock", "true");
    params.set("page", String(filters.page));

    api
      .get(`/products?${params}`)
      .then((r) => {
        setProducts(r.data.products || []);
        setPagination({
          totalPages: r.data.totalPages,
          currentPage: r.data.currentPage,
          total: r.data.total,
        });
      })
      .catch((err) => {
        setError(err.response?.data?.message || "Failed to load catalog products.");
      })
      .finally(() => setLoading(false));
  }, [filters]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  const handleFilter = (key, val) => setFilters((p) => ({ ...p, [key]: val, page: 1 }));
  const resetFilters = () => setFilters({ search: "", category: "", sort: "-createdAt", inStock: "", page: 1 });

  const handleAddToCart = async (productId) => {
    if (!user) return toast.error("Please login to add to cart");
    if (user.role !== "customer") return toast.error("Switch to a Buyer Account to place orders");
    setAddingId(productId);
    try {
      await dispatch(addToCart({ productId, quantity: 1 }));
    } finally {
      setAddingId("");
    }
  };

  const toggleWishlist = async (productId) => {
    if (!user || user.role !== "customer") return toast.error("Sign in as a buyer to save items");
    const isSaved = wishlistIds.includes(productId);
    try {
      if (isSaved) {
        await api.delete(`/wishlist/${productId}`);
        setWishlistIds((prev) => prev.filter((id) => id !== productId));
        toast.success("Removed from wishlist");
      } else {
        await api.post(`/wishlist/${productId}`);
        setWishlistIds((prev) => [...prev, productId]);
        toast.success("Saved to wishlist");
      }
    } catch (err) {
      toast.error(err.response?.data?.message || "Wishlist update failed");
    }
  };

  const imgSrc = (img) => (img ? imgUrl(img) : null);
  const storeEyebrow = tenant.isConfigured ? tenant.name : platform.suite.store.name;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10">
      <PageHeader
        eyebrow={storeEyebrow}
        title="Wholesale Catalog"
        subtitle={`${pagination.total || 0} verified SKU(s) available for institutional ordering`}
        actions={
          <div className="flex items-center gap-2">
            <label htmlFor="catalog-sort" className="text-xs font-semibold text-slate-500 hidden sm:inline">
              Sort
            </label>
            <select
              id="catalog-sort"
              value={filters.sort}
              onChange={(e) => handleFilter("sort", e.target.value)}
              className="input w-auto text-xs sm:text-sm py-2 pr-8"
            >
              <option value="-createdAt">Newest Listed</option>
              <option value="distributorPrice">Price: Low to High</option>
              <option value="-distributorPrice">Price: High to Low</option>
            </select>
          </div>
        }
      />

      {/* Filter Toolbar */}
      <div className="card p-3.5 sm:p-4 mb-6 space-y-3">
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
          <div className="relative flex-1">
            <FaSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs pointer-events-none" />
            <input
              type="text"
              value={filters.search}
              onChange={(e) => handleFilter("search", e.target.value)}
              className="input pl-9 text-sm py-2.5"
              placeholder="Search medicines, generics, or manufacturers..."
            />
          </div>
          <div className="sm:w-56">
            <select
              value={filters.category}
              onChange={(e) => handleFilter("category", e.target.value)}
              className="input text-sm py-2.5"
            >
              <option value="">All Categories</option>
              {categories.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 cursor-pointer px-2">
            <input
              type="checkbox"
              checked={filters.inStock === "true"}
              onChange={(e) => handleFilter("inStock", e.target.checked ? "true" : "")}
              className="w-4 h-4 accent-primary"
            />
            <span>In Stock Only</span>
          </label>
          {(filters.search || filters.category || filters.inStock === "true" || filters.sort !== "-createdAt") && (
            <button onClick={resetFilters} className="btn-outline py-2.5 text-xs sm:text-sm whitespace-nowrap">
              Reset
            </button>
          )}
        </div>

        {/* Category Quick Pills */}
        {categories.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            <button
              type="button"
              onClick={() => handleFilter("category", "")}
              className={`min-h-0 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap border transition-colors ${
                !filters.category
                  ? "bg-primary text-white border-primary"
                  : "bg-slate-50 text-slate-600 border-slate-200 hover:border-slate-300"
              }`}
            >
              All
            </button>
            {categories.slice(0, 8).map((c) => (
              <button
                key={c._id}
                type="button"
                onClick={() => handleFilter("category", c._id)}
                className={`min-h-0 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap border transition-colors ${
                  filters.category === c._id
                    ? "bg-primary text-white border-primary"
                    : "bg-slate-50 text-slate-600 border-slate-200 hover:border-slate-300"
                }`}
              >
                {c.name}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Product Grid */}
      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-5">
          {[...Array(8)].map((_, i) => (
            <Skeleton key={i} />
          ))}
        </div>
      ) : error ? (
        <EmptyState
          icon={FaPills}
          suiteTag={storeEyebrow}
          title="Unable to load catalog"
          description={error}
          action={
            <button onClick={loadProducts} className="btn-primary">
              Retry
            </button>
          }
        />
      ) : products.length === 0 ? (
        <EmptyState
          icon={FaSearch}
          suiteTag={storeEyebrow}
          title="No matching medicines found"
          description="Adjust your search query or clear category filters to view the full catalog."
          action={
            <button onClick={resetFilters} className="btn-outline">
              Reset Filters
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-5">
          {products.map((p) => {
            const marginPct =
              p.mrp > p.distributorPrice && p.mrp > 0
                ? Math.round(((p.mrp - p.distributorPrice) / p.mrp) * 100)
                : 0;
            return (
              <div
                key={p._id}
                className="card overflow-hidden flex flex-col hover:border-slate-300 hover:shadow-saas-md transition-all group"
              >
                <Link
                  to={`/products/${p._id}`}
                  className="relative h-36 sm:h-44 bg-slate-50/80 border-b border-slate-100 flex items-center justify-center p-3 overflow-hidden"
                >
                  {imgSrc(p.image) ? (
                    <img
                      src={imgSrc(p.image)}
                      alt={p.name}
                      className="w-full h-full object-contain transition-transform duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <FaPills className="text-3xl text-slate-300" />
                  )}

                  <div className="absolute top-2 left-2 flex flex-col gap-1">
                    {p.prescriptionRequired && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-red-50 text-red-700 border border-red-200/80">
                        Rx
                      </span>
                    )}
                    {p.stock < 10 && p.stock > 0 && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200/80">
                        Low Stock
                      </span>
                    )}
                  </div>

                  {marginPct > 0 && (
                    <span className="absolute top-2 right-2 px-2 py-0.5 rounded-md text-[10px] font-bold bg-secondary-light text-secondary-dark border border-secondary/20 tabular-nums">
                      -{marginPct}%
                    </span>
                  )}
                </Link>

                <div className="p-3 sm:p-4 flex-1 flex flex-col">
                  <p className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-secondary truncate mb-1">
                    {p.category?.name || "General"}
                  </p>
                  <Link
                    to={`/products/${p._id}`}
                    className="font-semibold text-xs sm:text-sm text-slate-900 hover:text-primary line-clamp-2 leading-snug mb-1 transition-colors"
                    title={p.name}
                  >
                    {p.name}
                  </Link>
                  <p className="text-[11px] text-slate-500 truncate mb-2.5">{p.manufacturer}</p>

                  <div className="mt-auto">
                    <div className="flex items-baseline gap-1.5 mb-1.5 tabular-nums">
                      <span className="font-bold text-primary text-sm sm:text-base">
                        ₹{p.distributorPrice}
                      </span>
                      <span className="text-[11px] text-slate-400 line-through">₹{p.mrp}</span>
                    </div>

                    <p
                      className={`inline-flex items-center gap-1.5 text-[11px] font-semibold mb-3 ${
                        p.stock > 10 ? "text-emerald-700" : p.stock > 0 ? "text-amber-700" : "text-red-600"
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          p.stock > 10 ? "bg-emerald-500" : p.stock > 0 ? "bg-amber-500" : "bg-red-500"
                        }`}
                      />
                      {p.stock > 0 ? "In Stock" : "Out of Stock"}
                    </p>

                    <div className="flex gap-1.5 sm:gap-2">
                      <Link
                        to={`/products/${p._id}`}
                        className="btn-outline flex-1 py-2 px-2.5 text-xs justify-center min-h-0"
                      >
                        Details
                      </Link>
                      {user?.role === "customer" && (
                        <>
                          <button
                            type="button"
                            onClick={() => toggleWishlist(p._id)}
                            aria-label={wishlistIds.includes(p._id) ? "Remove from wishlist" : "Add to wishlist"}
                            className={`px-2.5 py-2 rounded-lg border text-xs min-h-0 transition-colors ${
                              wishlistIds.includes(p._id)
                                ? "border-red-200 bg-red-50 text-red-500"
                                : "border-slate-200 text-slate-400 hover:text-red-500 hover:border-red-200"
                            }`}
                          >
                            {wishlistIds.includes(p._id) ? <FaHeart /> : <FaRegHeart />}
                          </button>
                          {p.stock > 0 && (
                            <button
                              onClick={() => handleAddToCart(p._id)}
                              disabled={addingId === p._id}
                              className="btn-storefront flex-1 py-2 px-2.5 text-xs justify-center min-h-0 disabled:opacity-60"
                            >
                              <FaCartPlus className="text-[11px]" /> {addingId === p._id ? "..." : "Add"}
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {pagination.totalPages > 1 && (
        <div className="flex items-center justify-center gap-1.5 mt-10 tabular-nums">
          {filters.page > 1 && (
            <button
              onClick={() => setFilters((p) => ({ ...p, page: p.page - 1 }))}
              className="w-9 h-9 min-h-0 flex items-center justify-center border border-slate-200 bg-white rounded-lg hover:border-primary text-sm text-slate-700"
              aria-label="Previous page"
            >
              ‹
            </button>
          )}
          {[...Array(pagination.totalPages)].map((_, i) => (
            <button
              key={i}
              onClick={() => setFilters((p) => ({ ...p, page: i + 1 }))}
              className={`w-9 h-9 min-h-0 flex items-center justify-center rounded-lg text-sm font-semibold transition-all ${
                filters.page === i + 1
                  ? "bg-primary text-white shadow-saas-sm"
                  : "border border-slate-200 bg-white text-slate-700 hover:border-primary"
              }`}
            >
              {i + 1}
            </button>
          ))}
          {filters.page < pagination.totalPages && (
            <button
              onClick={() => setFilters((p) => ({ ...p, page: p.page + 1 }))}
              className="w-9 h-9 min-h-0 flex items-center justify-center border border-slate-200 bg-white rounded-lg hover:border-primary text-sm text-slate-700"
              aria-label="Next page"
            >
              ›
            </button>
          )}
        </div>
      )}
    </div>
  );
}
