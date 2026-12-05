import { createSlice, createAsyncThunk } from "@reduxjs/toolkit";
import api from "../../services/api";
import toast from "react-hot-toast";

export const fetchCart = createAsyncThunk("cart/fetch", async (_, { rejectWithValue }) => {
  try {
    const res = await api.get("/cart");
    return res.data.cart;
  } catch (err) {
    return rejectWithValue(err.response?.data?.message || "Failed to load cart");
  }
});

export const addToCart = createAsyncThunk("cart/add", async (data, { rejectWithValue }) => {
  try {
    const res = await api.post("/cart/add", data);
    toast.success("Added to cart");
    return res.data.cart;
  } catch (err) {
    const msg = err.response?.data?.message || "Could not add item to cart";
    toast.error(msg);
    return rejectWithValue(msg);
  }
});

export const updateCart = createAsyncThunk("cart/update", async (data, { rejectWithValue }) => {
  try {
    const res = await api.put("/cart/update", data);
    return res.data.cart;
  } catch (err) {
    const msg = err.response?.data?.message || "Could not update cart quantity";
    toast.error(msg);
    return rejectWithValue(msg);
  }
});

export const removeFromCart = createAsyncThunk("cart/remove", async (productId, { rejectWithValue }) => {
  try {
    const res = await api.delete(`/cart/remove/${productId}`);
    return res.data.cart;
  } catch (err) {
    const msg = err.response?.data?.message || "Could not remove item";
    toast.error(msg);
    return rejectWithValue(msg);
  }
});

export const clearCart = createAsyncThunk("cart/clear", async (_, { rejectWithValue }) => {
  try {
    await api.delete("/cart/clear");
    return { items: [], subtotal: 0, gstAmount: 0, total: 0, archivedItems: [], staleItems: [] };
  } catch (err) {
    const msg = err.response?.data?.message || "Could not clear cart";
    toast.error(msg);
    return rejectWithValue(msg);
  }
});

const INITIAL_CART_STATE = {
  items: [],
  subtotal: 0,
  gstAmount: 0,
  total: 0,
  archivedItems: [],
  staleItems: [],
  loading: false,
  error: null,
};

const cartSlice = createSlice({
  name: "cart",
  initialState: INITIAL_CART_STATE,
  reducers: {
    resetCart(state) {
      Object.assign(state, INITIAL_CART_STATE);
    },
  },
  extraReducers: (b) => {
    const setCart = (state, action) => {
      if (action.payload) {
        state.items = action.payload.items || [];
        state.subtotal = action.payload.subtotal || 0;
        state.gstAmount = action.payload.gstAmount || 0;
        state.total = action.payload.total || 0;
        state.archivedItems = action.payload.archivedItems || [];
        state.staleItems = action.payload.staleItems || [];
      }
      state.loading = false;
      state.error = null;
    };
    const setRejected = (state, action) => {
      state.loading = false;
      state.error = action.payload || "Cart request failed";
    };

    b.addCase(fetchCart.pending, (s) => { s.loading = true; s.error = null; })
      .addCase(fetchCart.fulfilled, setCart)
      .addCase(fetchCart.rejected, setRejected)
      .addCase(addToCart.fulfilled, setCart)
      .addCase(addToCart.rejected, (s, a) => { s.error = a.payload || null; })
      .addCase(updateCart.fulfilled, setCart)
      .addCase(updateCart.rejected, (s, a) => { s.error = a.payload || null; })
      .addCase(removeFromCart.fulfilled, setCart)
      .addCase(removeFromCart.rejected, (s, a) => { s.error = a.payload || null; })
      .addCase(clearCart.fulfilled, setCart)
      .addCase(clearCart.rejected, (s, a) => { s.error = a.payload || null; });
  },
});

export const { resetCart } = cartSlice.actions;
export default cartSlice.reducer;
