const router = require("express").Router();
const ctrl = require("../controllers/wishlistController");
const { requireTenantContext } = require("../middleware/tenantContext");
const { protectCustomer } = require("../middleware/auth");

router.use(requireTenantContext, protectCustomer);

router.get("/", ctrl.getWishlist);
router.post("/:productId", ctrl.addToWishlist);
router.delete("/:productId", ctrl.removeFromWishlist);

module.exports = router;
