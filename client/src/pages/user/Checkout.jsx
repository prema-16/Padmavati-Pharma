import { imgUrl } from "../../services/imageHelper";
import { useState, useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import {
  FaMoneyBillWave,
  FaUniversity,
  FaCreditCard,
  FaCheckCircle,
  FaPills,
  FaShieldAlt,
  FaShoppingCart,
} from "react-icons/fa";
import api from "../../services/api";
import { fetchCart, resetCart } from "../../redux/slices/cartSlice";
import toast from "react-hot-toast";
import Spinner from "../../components/common/Spinner";
import EmptyState from "../../components/common/EmptyState";
import PageHeader from "../../components/ui/PageHeader";
import { useDocumentTitle } from "../../hooks/useDocumentTitle";
import { useTenantBrand } from "../../context/TenantBrandContext";
import { INDIA_STATES } from "../../utils/constants";

const PAYMENT = [
  { value: "COD", icon: FaMoneyBillWave, label: "Cash on Delivery", desc: "Pay upon verified stock arrival", color: "text-emerald-600" },
  { value: "Bank Transfer", icon: FaUniversity, label: "Bank Transfer", desc: "NEFT / RTGS settlement", color: "text-primary" },
  { value: "Credit", icon: FaCreditCard, label: "Credit (30 days)", desc: "Approved partner pharmacies only", color: "text-secondary" },
];

export default function Checkout() {
  useDocumentTitle("Checkout", "store");
  const { platform, tenant } = useTenantBrand();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { user } = useSelector((s) => s.auth);
  const { items, subtotal, gstAmount, total, loading, error } = useSelector((s) => s.cart);
  const [paymentMethod] = useState("COD");
  const [placing, setPlacing] = useState(false);
  const idempotencyRef = useRef({ signature: null, key: null });
  const [addr, setAddr] = useState({
    companyName: user?.companyName || "",
    contactPerson: user?.name || "",
    phone: user?.phone || "",
    street: user?.address?.street || "",
    city: user?.address?.city || "",
    state: user?.address?.state || "",
    zipCode: user?.address?.zipCode || "",
    country: "India",
  });

  useEffect(() => {
    dispatch(fetchCart());
  }, [dispatch]);

  const minOrderAmount = tenant.settings?.minOrderAmount || 0;
  const belowMinOrder = minOrderAmount > 0 && (total || 0) < minOrderAmount;

  const handlePlace = async (e) => {
    e.preventDefault();
    if (!items?.length) return toast.error("Cart is empty");
    if (belowMinOrder) {
      return toast.error(`Minimum order amount is ₹${minOrderAmount.toFixed(2)}`);
    }

    const payload = { shippingAddress: addr, paymentMethod };
    const signature = JSON.stringify({
      payload,
      items: items.map((i) => [i.product?._id || i.product, i.quantity]),
    });

    if (idempotencyRef.current.signature !== signature || !idempotencyRef.current.key) {
      const generatedKey =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
      idempotencyRef.current = { signature, key: generatedKey };
    }

    setPlacing(true);
    try {
      const res = await api.post("/orders", payload, {
        headers: { "Idempotency-Key": idempotencyRef.current.key },
      });
      idempotencyRef.current = { signature: null, key: null };
      dispatch(resetCart());
      toast.success("Order placed successfully!");
      navigate(`/orders/${res.data.order._id}`);
    } catch (err) {
      if (err.response?.status === 400) {
        dispatch(fetchCart());
      }
      const msg =
        err.response?.data?.errors?.[0]?.message ||
        err.response?.data?.message ||
        "Failed to place order";
      toast.error(msg);
    } finally {
      setPlacing(false);
    }
  };

  if (loading) return <Spinner />;

  const storeEyebrow = tenant.isConfigured ? tenant.name : platform.suite.store.name;

  if (error && !items?.length) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <EmptyState
          icon={FaShoppingCart}
          suiteTag={storeEyebrow}
          title="Unable to load checkout"
          description={error}
          action={<button type="button" onClick={() => dispatch(fetchCart())} className="btn-primary">Retry</button>}
        />
      </div>
    );
  }

  if (!items?.length) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <EmptyState
          icon={FaShoppingCart}
          suiteTag={storeEyebrow}
          title="Your cart is empty"
          description="Add medicines from the catalog before proceeding to checkout."
          action={<Link to="/products" className="btn-storefront">Browse Catalog</Link>}
        />
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10">
      <PageHeader
        eyebrow={storeEyebrow}
        title="Checkout"
        subtitle="Confirm verified pharmacy delivery details and payment terms"
        backTo="/cart"
        backLabel="Back to Cart"
      />

      <form onSubmit={handlePlace} className="grid lg:grid-cols-[1fr_360px] gap-6 items-start">
        <div className="space-y-5">
          {/* Shipping Details */}
          <div className="card p-5 sm:p-6">
            <h3 className="font-bold text-sm text-slate-900 mb-4 flex items-center gap-2.5">
              <span className="w-6 h-6 bg-primary text-white rounded-md flex items-center justify-center text-xs font-bold tabular-nums">
                1
              </span>
              Delivery Details
            </h3>
            <div className="space-y-3.5">
              <div className="grid sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="label text-xs">Store / Company *</label>
                  <input
                    required
                    value={addr.companyName}
                    onChange={(e) => setAddr({ ...addr, companyName: e.target.value })}
                    className="input py-2.5 text-sm"
                    placeholder="City Care Pharmacy"
                  />
                </div>
                <div>
                  <label className="label text-xs">Contact Person *</label>
                  <input
                    required
                    value={addr.contactPerson}
                    onChange={(e) => setAddr({ ...addr, contactPerson: e.target.value })}
                    className="input py-2.5 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="label text-xs">Phone *</label>
                <input
                  required
                  value={addr.phone}
                  onChange={(e) => setAddr({ ...addr, phone: e.target.value })}
                  className="input py-2.5 text-sm"
                  placeholder="10-digit number"
                />
              </div>
              <div>
                <label className="label text-xs">Street Address *</label>
                <input
                  required
                  value={addr.street}
                  onChange={(e) => setAddr({ ...addr, street: e.target.value })}
                  className="input py-2.5 text-sm"
                  placeholder="123 Medical Street"
                />
              </div>
              <div className="grid grid-cols-2 gap-3.5">
                <div>
                  <label className="label text-xs">City *</label>
                  <input
                    required
                    value={addr.city}
                    onChange={(e) => setAddr({ ...addr, city: e.target.value })}
                    className="input py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="label text-xs">PIN Code *</label>
                  <input
                    required
                    value={addr.zipCode}
                    onChange={(e) => setAddr({ ...addr, zipCode: e.target.value })}
                    className="input py-2.5 text-sm"
                    maxLength="6"
                  />
                </div>
              </div>
              <div>
                <label className="label text-xs">State *</label>
                <select
                  required
                  value={addr.state}
                  onChange={(e) => setAddr({ ...addr, state: e.target.value })}
                  className="input py-2.5 text-sm"
                >
                  <option value="">Select State</option>
                  {INDIA_STATES.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Payment Method */}
          <div className="card p-5 sm:p-6">
            <h3 className="font-bold text-sm text-slate-900 mb-4 flex items-center gap-2.5">
              <span className="w-6 h-6 bg-primary text-white rounded-md flex items-center justify-center text-xs font-bold tabular-nums">
                2
              </span>
              Payment Method
            </h3>
            <div className="space-y-2.5">
              {PAYMENT.map((p) => {
                const disabled = p.value !== "COD";
                return (
                  <div
                    key={p.value}
                    className={`flex items-center gap-3 p-3.5 border rounded-xl transition-all ${disabled
                      ? "border-slate-200 bg-slate-50 opacity-60 cursor-not-allowed"
                      : "border-primary bg-primary-light/50 cursor-pointer"
                      }`}
                  >
                    <input
                      type="radio"
                      name="payment"
                      value={p.value}
                      checked={!disabled}
                      disabled={disabled}
                      className="accent-primary"
                      readOnly
                    />
                    <p.icon className={`text-lg ${p.color}`} />
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-sm text-slate-900">{p.label}</p>
                      <p className="text-xs text-slate-500">{p.desc}</p>
                    </div>
                    {disabled && (
                      <span className="text-[10px] font-bold px-2 py-0.5 bg-amber-50 text-amber-700 border border-amber-200 rounded-md flex-shrink-0">
                        Coming Soon
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Sticky Order Summary & CTA */}
        <div className="card p-5 sm:p-6 lg:sticky lg:top-24 space-y-5">
          <div>
            <h3 className="font-bold text-sm text-slate-900 mb-3 tabular-nums">
              Order Summary ({items?.length || 0} items)
            </h3>
            <div className="space-y-2.5 max-h-56 overflow-y-auto pr-1">
              {items?.map(
                (item) =>
                  item.product && (
                    <div key={item._id} className="flex items-center gap-2.5">
                      <div className="w-10 h-10 rounded-lg bg-slate-50 border border-slate-200/80 flex-shrink-0 overflow-hidden flex items-center justify-center">
                        {item.product.image ? (
                          <img src={imgUrl(item.product.image)} className="w-full h-full object-contain" alt="" />
                        ) : (
                          <FaPills className="text-sm text-slate-300" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold text-slate-800 truncate">{item.product.name}</p>
                        <p className="text-xs text-slate-400 tabular-nums">Qty {item.quantity}</p>
                      </div>
                      <span className="text-xs font-bold text-primary tabular-nums">
                        ₹{(item.product.distributorPrice * item.quantity).toFixed(2)}
                      </span>
                    </div>
                  )
              )}
            </div>
          </div>

          <div className="border-t border-slate-200 pt-3.5 space-y-2 text-sm tabular-nums">
            <div className="flex justify-between">
              <span className="text-slate-500">Subtotal</span>
              <span className="font-medium text-slate-900">₹{(subtotal || 0).toFixed(2)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">GST</span>
              <span className="font-medium text-slate-900">₹{(gstAmount || 0).toFixed(2)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Shipping</span>
              <span className="text-emerald-600 font-semibold">FREE</span>
            </div>
          </div>

          <div className="flex justify-between items-baseline font-bold text-base border-t border-slate-200 pt-3.5 tabular-nums">
            <span className="text-slate-900">Total</span>
            <span className="text-primary text-xl">₹{(total || 0).toFixed(2)}</span>
          </div>

          {belowMinOrder && (
            <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              This storefront requires a minimum order of ₹{minOrderAmount.toFixed(2)}.{" "}
              <Link to="/products" className="font-semibold underline">Add items</Link>
            </div>
          )}

          <button
            type="submit"
            disabled={placing || belowMinOrder}
            className="btn-storefront w-full py-3.5 text-sm sm:text-base justify-center disabled:opacity-60"
          >
            {placing ? (
              "Placing Order..."
            ) : (
              <>
                <FaCheckCircle /> Place Order
              </>
            )}
          </button>

          <p className="text-center text-xs text-slate-400 flex items-center justify-center gap-1.5">
            <FaShieldAlt className="text-secondary text-[11px]" />
            <span>Secured institutional checkout</span>
          </p>
        </div>
      </form>
    </div>
  );
}
