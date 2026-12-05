import { imgUrl } from "../../services/imageHelper";
import { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import { FaTrash, FaCartPlus, FaHeart, FaPills } from "react-icons/fa";
import api from "../../services/api";
import { useDispatch } from "react-redux";
import { addToCart } from "../../redux/slices/cartSlice";
import Spinner from "../../components/common/Spinner";
import EmptyState from "../../components/common/EmptyState";
import PageHeader from "../../components/ui/PageHeader";
import { useDocumentTitle } from "../../hooks/useDocumentTitle";
import { useTenantBrand } from "../../context/TenantBrandContext";
import toast from "react-hot-toast";

export default function Wishlist() {
  useDocumentTitle("Wishlist", "store");
  const { platform, tenant } = useTenantBrand();
  const dispatch = useDispatch();
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadWishlist = useCallback(() => {
    setLoading(true);
    setError("");
    api
      .get("/wishlist")
      .then((r) => setProducts(r.data.products || []))
      .catch((err) => setError(err.response?.data?.message || "Failed to load saved items."))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadWishlist();
  }, [loadWishlist]);

  const remove = async (id) => {
    try {
      await api.delete(`/wishlist/${id}`);
      setProducts((p) => p.filter((x) => x._id !== id));
      toast.success("Removed from wishlist");
    } catch (err) {
      toast.error(err.response?.data?.message || "Could not remove item");
    }
  };

  if (loading) return <Spinner />;

  const storeEyebrow = tenant.isConfigured ? tenant.name : platform.suite.store.name;

  if (error) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <EmptyState
          icon={FaHeart}
          suiteTag={storeEyebrow}
          title="Unable to load wishlist"
          description={error}
          action={<button type="button" onClick={loadWishlist} className="btn-primary">Retry</button>}
        />
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10">
      <PageHeader
        eyebrow={storeEyebrow}
        title="Saved Catalog"
        subtitle={`${products.length} item${products.length === 1 ? "" : "s"} bookmarked for repeat wholesale ordering`}
        backTo="/products"
        backLabel="Catalog"
      />

      {products.length === 0 ? (
        <EmptyState
          icon={FaHeart}
          suiteTag={storeEyebrow}
          title="Your wishlist is empty"
          description="Save frequently ordered items for faster repeat fulfillment."
          action={
            <Link to="/products" className="btn-storefront inline-flex">
              Browse Catalog
            </Link>
          }
        />
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5 sm:gap-5">
          {products.map((p) => (
            <div
              key={p._id}
              className="card overflow-hidden flex flex-col hover:border-slate-300 hover:shadow-saas-md transition-all"
            >
              <Link
                to={`/products/${p._id}`}
                className="h-40 overflow-hidden bg-slate-50/80 border-b border-slate-100 flex items-center justify-center p-3"
              >
                {p.image ? (
                  <img src={imgUrl(p.image)} alt={p.name} className="w-full h-full object-contain" />
                ) : (
                  <FaPills className="text-3xl text-slate-300" />
                )}
              </Link>
              <div className="p-4 flex-1 flex flex-col">
                <p className="text-secondary text-[11px] font-bold uppercase tracking-wider mb-1 truncate">
                  {p.category?.name || "Catalog"}
                </p>
                <Link
                  to={`/products/${p._id}`}
                  className="font-semibold text-sm truncate mb-1 text-slate-900 hover:text-primary min-h-0"
                >
                  {p.name}
                </Link>
                <p className="font-bold text-primary mb-3 tabular-nums mt-auto">₹{p.distributorPrice}</p>
                <div className="flex gap-2">
                  <Link
                    to={`/products/${p._id}`}
                    className="btn-outline flex-1 py-2 px-2.5 text-xs justify-center min-h-0"
                  >
                    View
                  </Link>
                  <button
                    type="button"
                    onClick={() => dispatch(addToCart({ productId: p._id, quantity: 1 }))}
                    className="p-2 min-h-0 bg-primary-light text-primary rounded-lg hover:bg-primary hover:text-white transition-colors"
                    aria-label="Add to cart"
                  >
                    <FaCartPlus />
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(p._id)}
                    className="p-2 min-h-0 bg-red-50 text-red-500 rounded-lg hover:bg-red-100 transition-colors"
                    aria-label="Remove from wishlist"
                  >
                    <FaTrash />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
