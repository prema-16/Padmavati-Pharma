import { imgUrl } from "../../services/imageHelper";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { FaTrash, FaShoppingBag, FaArrowLeft, FaShoppingCart, FaPills, FaLock } from "react-icons/fa";
import { fetchCart, updateCart, removeFromCart, clearCart } from "../../redux/slices/cartSlice";
import Spinner from "../../components/common/Spinner";
import EmptyState from "../../components/common/EmptyState";
import ConfirmDialog from "../../components/common/ConfirmDialog";
import PageHeader from "../../components/ui/PageHeader";
import { useDocumentTitle } from "../../hooks/useDocumentTitle";
import { useTenantBrand } from "../../context/TenantBrandContext";

export default function Cart() {
  useDocumentTitle("Cart", "store");
  const { platform, tenant } = useTenantBrand();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { items, subtotal, gstAmount, total, loading, error, archivedItems } = useSelector((s) => s.cart);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    dispatch(fetchCart());
  }, [dispatch]);

  const handleQty = (productId, qty) => {
    if (qty < 1) return;
    dispatch(updateCart({ productId, quantity: qty }));
  };

  if (loading) return <Spinner />;

  const storeEyebrow = tenant.isConfigured ? tenant.name : platform.suite.store.name;
  const minOrder = tenant.settings?.minOrderAmount || 0;

  if (error && !items?.length) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <EmptyState
          icon={FaShoppingCart}
          suiteTag={storeEyebrow}
          title="Unable to load cart"
          description={error}
          action={<button type="button" onClick={() => dispatch(fetchCart())} className="btn-primary">Retry</button>}
        />
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10">
      <PageHeader
        eyebrow={storeEyebrow}
        title="Wholesale Cart"
        subtitle={
          items?.length > 0
            ? `${items.length} line item${items.length > 1 ? "s" : ""} ready for checkout`
            : "Review active medicines and GST breakdown before ordering"
        }
        backTo="/products"
        backLabel="Continue Shopping"
      />

      {archivedItems?.length > 0 && (
        <div className="card bg-amber-50/70 border-amber-200 px-4 py-3 mb-5 text-xs text-amber-900">
          {archivedItems.length} discontinued or inactive catalog item(s) were removed from order calculation.
        </div>
      )}

      {!items?.length ? (
        <EmptyState
          icon={FaShoppingCart}
          suiteTag={storeEyebrow}
          title="Your cart is empty"
          description="Browse verified pharmaceutical inventory and add items to your wholesale cart."
          action={
            <Link to="/products" className="btn-storefront inline-flex">
              Browse Catalog
            </Link>
          }
        />
      ) : (
        <div className="flex flex-col lg:grid lg:grid-cols-[1fr_340px] gap-6 lg:items-start">
          {/* Items list */}
          <div className="space-y-3">
            {items.map((item) => {
              if (!item.product) return null;
              const lineTotal = item.product.distributorPrice * item.quantity;
              const gst = (lineTotal * (item.product.gstPercentage ?? 12)) / 100;

              return (
                <div key={item._id} className="card p-4 flex gap-3.5 items-start">
                  <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-lg overflow-hidden bg-slate-50 border border-slate-200/80 flex-shrink-0 flex items-center justify-center">
                    {item.product.image ? (
                      <img src={imgUrl(item.product.image)} alt="" className="w-full h-full object-contain p-1" />
                    ) : (
                      <FaPills className="text-xl text-slate-300" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <Link
                      to={`/products/${item.product._id}`}
                      className="font-semibold text-sm text-slate-900 line-clamp-2 leading-snug hover:text-primary transition-colors min-h-0"
                    >
                      {item.product.name}
                    </Link>
                    <p className="text-xs text-slate-500 mt-0.5 mb-3">{item.product.manufacturer}</p>

                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      {/* Qty stepper */}
                      <div className="flex items-center border border-slate-300 bg-white rounded-lg overflow-hidden">
                        <button
                          type="button"
                          onClick={() => handleQty(item.product._id, item.quantity - 1)}
                          className="w-8 h-8 min-h-0 flex items-center justify-center text-slate-600 hover:bg-slate-100 font-bold text-base"
                        >
                          −
                        </button>
                        <span className="w-9 text-center font-bold text-sm text-slate-900 tabular-nums">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleQty(item.product._id, item.quantity + 1)}
                          className="w-8 h-8 min-h-0 flex items-center justify-center text-slate-600 hover:bg-slate-100 font-bold text-base"
                        >
                          +
                        </button>
                      </div>

                      <div className="flex items-center gap-3 ml-auto">
                        <div className="text-right tabular-nums">
                          <p className="font-bold text-primary text-sm sm:text-base">
                            ₹{(lineTotal + gst).toFixed(0)}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            ₹{item.product.distributorPrice} × {item.quantity}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => dispatch(removeFromCart(item.product._id))}
                          className="w-8 h-8 min-h-0 rounded-lg bg-red-50 text-red-500 flex items-center justify-center hover:bg-red-100 transition-colors"
                          aria-label="Remove item"
                        >
                          <FaTrash className="text-xs" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}

            <div className="flex items-center justify-between pt-2">
              <Link
                to="/products"
                className="inline-flex items-center gap-2 text-primary text-sm font-semibold py-2 hover:text-secondary transition-colors"
              >
                <FaArrowLeft className="text-xs" /> Continue Shopping
              </Link>
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="text-xs font-semibold text-red-600 hover:underline min-h-0"
              >
                Clear Cart
              </button>
            </div>
          </div>

          {/* Summary */}
          <div className="card p-5 lg:sticky lg:top-24">
            <h3 className="font-bold text-base text-slate-900 mb-4">Order Summary</h3>
            <div className="space-y-2.5 text-sm tabular-nums">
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

            <div className="border-t border-slate-200 mt-4 pt-4 flex justify-between items-baseline font-bold text-base tabular-nums">
              <span className="text-slate-900">Total</span>
              <span className="text-primary text-lg">₹{(total || 0).toFixed(2)}</span>
            </div>

            {minOrder > 0 && total < minOrder && (
              <p className="mt-3 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                Minimum order for this storefront is ₹{minOrder.toFixed(2)} (add ₹{(minOrder - total).toFixed(2)} more).
              </p>
            )}

            <button
              type="button"
              onClick={() => navigate("/checkout")}
              className="btn-storefront w-full mt-5 py-3.5 text-sm sm:text-base justify-center"
            >
              <FaShoppingBag /> Proceed to Checkout
            </button>

            <div className="mt-3 bg-slate-50 border border-slate-200/80 rounded-lg p-2.5 text-xs text-slate-600 flex items-center justify-center gap-2">
              <FaLock className="text-secondary text-[11px]" />
              <span>Secure checkout with GST-compliant invoice</span>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmClear}
        title="Clear Wholesale Cart?"
        message="This will remove all items currently in your cart."
        confirmText="Clear Cart"
        onConfirm={async () => {
          setConfirmClear(false);
          await dispatch(clearCart());
        }}
        onCancel={() => setConfirmClear(false)}
      />
    </div>
  );
}
