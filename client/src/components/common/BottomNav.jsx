import { NavLink } from "react-router-dom";
import { useSelector } from "react-redux";
import { FaHome, FaPills, FaShoppingCart, FaBoxOpen, FaUser } from "react-icons/fa";

export default function BottomNav() {
  const { user } = useSelector((s) => s.auth);
  const { items } = useSelector((s) => s.cart);
  const cartCount = items?.length || 0;

  if (!user || user.role !== "customer") return null;

  const navItems = [
    { to: "/", label: "Home", icon: FaHome, end: true },
    { to: "/products", label: "Catalog", icon: FaPills },
    { to: "/cart", label: "Cart", icon: FaShoppingCart, badge: cartCount },
    { to: "/my-orders", label: "Orders", icon: FaBoxOpen },
    { to: "/profile", label: "Account", icon: FaUser },
  ];

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-50 sm:hidden bg-white/95 backdrop-blur-md border-t border-slate-200 shadow-saas-md">
      <div className="grid grid-cols-5 h-16">
        {navItems.map(({ to, label, icon: Icon, end, badge }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `relative flex flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors min-h-0 ${
                isActive ? "text-primary" : "text-slate-400 hover:text-slate-600"
              }`
            }
          >
            {({ isActive }) => (
              <>
                {isActive && (
                  <span className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-full bg-secondary" />
                )}
                <div className="relative">
                  <Icon className="text-lg" />
                  {badge > 0 && (
                    <span className="absolute -top-2 -right-2.5 bg-secondary text-white text-[10px] w-4 h-4 rounded-full flex items-center justify-center font-bold tabular-nums leading-none">
                      {badge > 9 ? "9+" : badge}
                    </span>
                  )}
                </div>
                <span>{label}</span>
              </>
            )}
          </NavLink>
        ))}
      </div>
      <div className="h-safe-bottom bg-white" />
    </nav>
  );
}
