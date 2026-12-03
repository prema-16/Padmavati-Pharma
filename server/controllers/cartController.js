const Cart = require("../models/Cart");
const Product = require("../models/Product");

const calcTotals = (items) => {
  let subtotal = 0;
  let gstAmount = 0;
  items.forEach(({ product, quantity }) => {
    if (product && product.distributorPrice !== undefined) {
      const price = product.distributorPrice * quantity;
      const gst = (price * (product.gstPercentage ?? 12)) / 100;
      subtotal += price;
      gstAmount += gst;
    }
  });
  return { subtotal, gstAmount, total: subtotal + gstAmount };
};

function getCartActor(req) {
  const actor = req.customer || req.user;
  const userModel = req.customer ? "CustomerAccount" : "User";
  return { actor, userModel };
}

function getCartItemProductId(item) {
  if (!item || !item.product) return null;
  return item.product._id ? item.product._id.toString() : item.product.toString();
}

function filterStoreActiveItems(items, storeId) {
  const targetStore = storeId.toString();
  const activeItems = [];
  const staleItems = [];

  (items || []).forEach((item) => {
    if (
      item.product &&
      item.product.isActive &&
      item.product.store &&
      item.product.store.toString() === targetStore
    ) {
      activeItems.push(item);
    } else {
      staleItems.push(item);
    }
  });

  return { activeItems, staleItems };
}

// @GET /api/cart
exports.getCart = async (req, res, next) => {
  try {
    const { actor } = getCartActor(req);
    const cart = await Cart.findOne({ store: req.storeId, user: actor._id }).populate("items.product");
    if (!cart) {
      return res.json({
        success: true,
        cart: { items: [], staleItems: [], archivedItems: [], subtotal: 0, gstAmount: 0, total: 0 },
      });
    }

    const { activeItems, staleItems } = filterStoreActiveItems(cart.items, req.storeId);

    // Move deleted, inactive, or foreign-store entries out of cart.items into archivedItems
    // so UI summary matches checkout state while still reporting staleItems cleanly.
    if (staleItems.length > 0) {
      const archivedAt = new Date();
      cart.archivedItems = Array.isArray(cart.archivedItems) ? cart.archivedItems : [];
      for (const stale of staleItems) {
        const pid = getCartItemProductId(stale);
        cart.archivedItems.push({
          product: pid || undefined,
          quantity: stale.quantity || 1,
          archivedAt,
          reason: stale.product ? "PRODUCT_DISCONTINUED" : "PRODUCT_DELETED_PRE_MIGRATION",
        });
      }
      cart.items = activeItems.map((item) => ({
        _id: item._id,
        product: getCartItemProductId(item),
        quantity: item.quantity,
      }));
      await cart.save();
    }

    const { subtotal, gstAmount, total } = calcTotals(activeItems);

    res.json({
      success: true,
      cart: {
        _id: cart._id,
        store: cart.store,
        user: cart.user,
        items: activeItems,
        staleItems,
        archivedItems: cart.archivedItems || [],
        subtotal,
        gstAmount,
        total,
      },
    });
  } catch (err) {
    next(err);
  }
};

// @POST /api/cart/add
exports.addToCart = async (req, res, next) => {
  try {
    const { actor, userModel } = getCartActor(req);
    const { productId, quantity = 1 } = req.body;

    // Strictly verify product exists, is active, AND belongs to the resolved store
    const product = await Product.findOne({
      _id: productId,
      store: req.storeId,
      isActive: true,
    });
    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }
    if (product.stock < quantity) {
      return res.status(400).json({ success: false, message: "Insufficient stock" });
    }

    let cart = await Cart.findOne({ store: req.storeId, user: actor._id });
    if (!cart) {
      cart = await Cart.create({
        store: req.storeId,
        user: actor._id,
        userModel,
        items: [],
      });
    }

    // Strip broken null-product references safely before indexing
    cart.items = cart.items.filter((i) => Boolean(getCartItemProductId(i)));

    const idx = cart.items.findIndex((i) => getCartItemProductId(i) === productId);
    if (idx > -1) {
      const newQty = cart.items[idx].quantity + quantity;
      if (newQty > product.stock) {
        return res.status(400).json({ success: false, message: "Insufficient stock" });
      }
      cart.items[idx].quantity = newQty;
    } else {
      cart.items.push({ product: productId, quantity });
    }

    await cart.save();
    await cart.populate("items.product");

    const { activeItems } = filterStoreActiveItems(cart.items, req.storeId);
    const { subtotal, gstAmount, total } = calcTotals(activeItems);

    res.json({
      success: true,
      message: "Added to cart",
      cart: { ...cart.toObject(), items: activeItems, subtotal, gstAmount, total },
    });
  } catch (err) {
    next(err);
  }
};

// @PUT /api/cart/update
exports.updateCart = async (req, res, next) => {
  try {
    const { actor } = getCartActor(req);
    const { productId, quantity } = req.body;

    const product = await Product.findOne({
      _id: productId,
      store: req.storeId,
      isActive: true,
    });
    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }
    if (product.stock < quantity) {
      return res.status(400).json({ success: false, message: "Insufficient stock" });
    }

    const cart = await Cart.findOne({ store: req.storeId, user: actor._id });
    if (!cart) {
      return res.status(404).json({ success: false, message: "Cart not found" });
    }

    cart.items = cart.items.filter((i) => Boolean(getCartItemProductId(i)));

    const item = cart.items.find((i) => getCartItemProductId(i) === productId);
    if (!item) {
      return res.status(404).json({ success: false, message: "Item not found in cart" });
    }

    item.quantity = quantity;
    await cart.save();
    await cart.populate("items.product");

    const { activeItems } = filterStoreActiveItems(cart.items, req.storeId);
    const { subtotal, gstAmount, total } = calcTotals(activeItems);

    res.json({
      success: true,
      cart: { ...cart.toObject(), items: activeItems, subtotal, gstAmount, total },
    });
  } catch (err) {
    next(err);
  }
};

// @DELETE /api/cart/remove/:productId
exports.removeFromCart = async (req, res, next) => {
  try {
    const { actor } = getCartActor(req);
    const cart = await Cart.findOne({ store: req.storeId, user: actor._id });
    if (cart) {
      cart.items = cart.items.filter((i) => {
        const pid = getCartItemProductId(i);
        return pid && pid !== req.params.productId;
      });
      await cart.save();
      await cart.populate("items.product");
    }

    const { activeItems } = cart ? filterStoreActiveItems(cart.items, req.storeId) : { activeItems: [] };
    const { subtotal, gstAmount, total } = calcTotals(activeItems);

    res.json({
      success: true,
      cart: cart
        ? { ...cart.toObject(), items: activeItems, subtotal, gstAmount, total }
        : { items: [], archivedItems: [], subtotal: 0, gstAmount: 0, total: 0 },
    });
  } catch (err) {
    next(err);
  }
};

// @DELETE /api/cart/clear
exports.clearCart = async (req, res, next) => {
  try {
    const { actor } = getCartActor(req);
    await Cart.findOneAndUpdate({ store: req.storeId, user: actor._id }, { items: [] });
    res.json({ success: true, message: "Cart cleared" });
  } catch (err) {
    next(err);
  }
};
