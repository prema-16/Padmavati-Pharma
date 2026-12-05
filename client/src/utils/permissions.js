const ROLE_DEFAULT_PERMISSIONS = {
  owner: [
    "catalog:read",
    "catalog:write",
    "orders:read",
    "orders:manage",
    "inventory:read",
    "inventory:adjust",
    "staff:manage",
    "settings:manage",
    "reports:view",
  ],
  admin: [
    "catalog:read",
    "catalog:write",
    "orders:read",
    "orders:manage",
    "inventory:read",
    "inventory:adjust",
    "reports:view",
  ],
  manager: [
    "catalog:read",
    "catalog:write",
    "orders:read",
    "orders:manage",
    "inventory:read",
  ],
  staff: [],
};

export const ALL_STAFF_PERMISSIONS = [
  { key: "catalog:read", label: "View Catalog & Reviews" },
  { key: "catalog:write", label: "Edit Products, Categories & Reviews" },
  { key: "orders:read", label: "View Orders, Buyers & Inquiries" },
  { key: "orders:manage", label: "Update Order & Inquiry Status" },
  { key: "inventory:read", label: "View Inventory Logs" },
  { key: "inventory:adjust", label: "Adjust Stock Levels" },
  { key: "staff:manage", label: "Manage Team Members" },
  { key: "settings:manage", label: "Edit Store Branding & Settings" },
  { key: "reports:view", label: "View Analytics & Sales Reports" },
];

export function hasStaffPermission(user, permission) {
  if (!user || !permission) return false;
  if (user.role === "owner") return true;
  if (Array.isArray(user.permissions) && user.permissions.includes(permission)) {
    return true;
  }
  const defaults = ROLE_DEFAULT_PERMISSIONS[user.role] || [];
  return defaults.includes(permission);
}
