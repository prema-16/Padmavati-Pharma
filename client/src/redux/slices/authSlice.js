import { createSlice, createAsyncThunk } from "@reduxjs/toolkit";
import api, { getActiveTenantSlug, setActiveTenantSlug } from "../../services/api";
import { resetCart } from "./cartSlice";
import toast from "react-hot-toast";

function readInitialUser() {
  try {
    const stored = localStorage.getItem("user");
    return stored ? JSON.parse(stored) : null;
  } catch {
    localStorage.removeItem("user");
    return null;
  }
}

const initialUser = readInitialUser();
const initialToken = localStorage.getItem("token") || null;

function normalizeCustomerUser(customer, storeSlug = "") {
  const addresses = Array.isArray(customer?.addresses) ? customer.addresses : [];
  const defaultAddr = addresses.find((a) => a.isDefault) || addresses[0] || {};
  return {
    ...customer,
    role: "customer",
    userType: "customer",
    storeSlug: storeSlug || getActiveTenantSlug() || customer?.storeSlug || "",
    address: defaultAddr,
  };
}

function normalizeStaffUser(user, membership, allStores = []) {
  return {
    ...user,
    role: membership.role,
    membershipRole: membership.role,
    permissions: membership.permissions || [],
    userType: "staff",
    storeSlug: membership.store?.slug || "",
    storeId: membership.store?._id || "",
    stores: allStores,
  };
}

export const login = createAsyncThunk(
  "auth/login",
  async (data, { rejectWithValue }) => {
    try {
      const { email, password, mode = "customer", tenantSlug = "", selectedStoreSlug = "" } = data;
      const targetSlug = (selectedStoreSlug || tenantSlug || getActiveTenantSlug() || "").trim().toLowerCase();

      if (mode === "staff") {
        const res = await api.post("/staff/auth/login", { email, password });
        const memberships = (res.data.stores || []).filter(
          (m) => m.store && m.store.status === "active"
        );

        if (memberships.length === 0) {
          return rejectWithValue("No active pharmacy staff memberships found for this account.");
        }

        const matched = targetSlug
          ? memberships.find((m) => m.store.slug === targetSlug)
          : memberships[0];

        if (targetSlug && !matched) {
          return rejectWithValue("You do not have an active staff membership at this pharmacy.");
        }

        const resolvedSlug = matched.store.slug;
        if (resolvedSlug) {
          setActiveTenantSlug(resolvedSlug);
        }

        const normalizedUser = normalizeStaffUser(res.data.user, matched, memberships);
        localStorage.setItem("token", res.data.token);
        localStorage.setItem("user", JSON.stringify(normalizedUser));
        return { token: res.data.token, user: normalizedUser, resolvedSlug };
      }

      // Default: tenant-scoped Customer login via /api/customer/auth/login
      const headers = targetSlug ? { "X-Store-Slug": targetSlug } : undefined;
      const res = await api.post("/customer/auth/login", { email, password }, { headers });
      const normalizedUser = normalizeCustomerUser(res.data.customer, targetSlug);
      localStorage.setItem("token", res.data.token);
      localStorage.setItem("user", JSON.stringify(normalizedUser));
      return { token: res.data.token, user: normalizedUser };
    } catch (err) {
      return rejectWithValue(err.response?.data?.message || "Login failed");
    }
  }
);

export const register = createAsyncThunk(
  "auth/register",
  async (data, { rejectWithValue }) => {
    try {
      const { tenantSlug = "", ...payload } = data;
      const targetSlug = (tenantSlug || getActiveTenantSlug() || "").trim().toLowerCase();
      const headers = targetSlug ? { "X-Store-Slug": targetSlug } : undefined;
      const res = await api.post("/customer/auth/register", payload, { headers });
      const normalizedUser = normalizeCustomerUser(res.data.customer, targetSlug);
      localStorage.setItem("token", res.data.token);
      localStorage.setItem("user", JSON.stringify(normalizedUser));
      return { token: res.data.token, user: normalizedUser };
    } catch (err) {
      return rejectWithValue(err.response?.data?.message || "Registration failed");
    }
  }
);

export const updateProfile = createAsyncThunk(
  "auth/updateProfile",
  async (data, { getState, rejectWithValue }) => {
    try {
      const existingUser = getState().auth?.user;
      const res = await api.put("/customer/auth/updateprofile", data);
      const normalizedUser = normalizeCustomerUser(
        res.data.customer,
        existingUser?.storeSlug || ""
      );
      localStorage.setItem("user", JSON.stringify(normalizedUser));
      return { user: normalizedUser };
    } catch (err) {
      return rejectWithValue(err.response?.data?.message || "Update failed");
    }
  }
);

export const performLogout = createAsyncThunk(
  "auth/performLogout",
  async (_, { getState, dispatch }) => {
    const { token, user } = getState().auth || {};
    if (token) {
      try {
        const endpoint =
          user?.userType === "staff" ? "/staff/auth/logout" : "/customer/auth/logout";
        await api.post(endpoint, null, { skipUnauthorizedRedirect: true });
      } catch {
        // Proceed with local cleanup even if token already expired
      }
    }
    dispatch(resetCart());
    dispatch(logout());
  }
);

const authSlice = createSlice({
  name: "auth",
  initialState: { user: initialUser, token: initialToken, loading: false, error: null },
  reducers: {
    logout(state) {
      state.user = null;
      state.token = null;
      localStorage.removeItem("token");
      localStorage.removeItem("user");
      toast.success("Logged out");
    },
    clearCrossTenantSession(state) {
      state.user = null;
      state.token = null;
      state.error = null;
      localStorage.removeItem("token");
      localStorage.removeItem("user");
    },
    updateSessionToken(state, action) {
      if (action.payload) {
        state.token = action.payload;
        localStorage.setItem("token", action.payload);
      }
    },
    syncStaffStoreContext(state, action) {
      const nextSlug = action.payload;
      if (!state.user || state.user.userType !== "staff") return;
      const memberships = state.user.stores || [];
      const matched = memberships.find(
        (m) => m.store?.slug === nextSlug && m.store?.status === "active"
      );
      if (!matched) {
        state.user = null;
        state.token = null;
        localStorage.removeItem("token");
        localStorage.removeItem("user");
      } else {
        const updated = {
          ...state.user,
          role: matched.role,
          membershipRole: matched.role,
          permissions: matched.permissions || [],
          storeSlug: matched.store.slug,
          storeId: matched.store._id,
        };
        state.user = updated;
        localStorage.setItem("user", JSON.stringify(updated));
      }
    },
    clearError(state) {
      state.error = null;
    },
  },
  extraReducers: (b) => {
    b.addCase(login.pending, (s) => { s.loading = true; s.error = null; })
      .addCase(login.fulfilled, (s, a) => { s.loading = false; s.user = a.payload.user; s.token = a.payload.token; })
      .addCase(login.rejected, (s, a) => { s.loading = false; s.error = a.payload; })
      .addCase(register.pending, (s) => { s.loading = true; s.error = null; })
      .addCase(register.fulfilled, (s, a) => { s.loading = false; s.user = a.payload.user; s.token = a.payload.token; })
      .addCase(register.rejected, (s, a) => { s.loading = false; s.error = a.payload; })
      .addCase(updateProfile.fulfilled, (s, a) => { s.user = a.payload.user; });
  },
});

export const { logout, clearCrossTenantSession, updateSessionToken, syncStaffStoreContext, clearError } = authSlice.actions;
export default authSlice.reducer;
