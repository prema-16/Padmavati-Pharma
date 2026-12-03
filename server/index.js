// Fix for Node.js v18+ DNS resolution issue with MongoDB Atlas SRV on Windows
const dns = require("dns");
dns.setServers(["8.8.8.8", "8.8.4.4", "1.1.1.1"]);
dns.setDefaultResultOrder("ipv4first");

require("dotenv").config();
require("express-async-errors");

const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const mongoSanitize = require("express-mongo-sanitize");
const rateLimit = require("express-rate-limit");
const path = require("path");

const connectDB = require("./config/db");
const errorHandler = require("./middleware/error");
const requestId = require("./middleware/requestId");
const logger = require("./utils/logger");

const app = express();

// Trust proxy for Render / Cloudflare
app.set("trust proxy", 1);

// Connect DB (skip during test runs if managed by test runner)
if (process.env.NODE_ENV !== "test") {
  connectDB();
}

// Request ID tracking for all requests
app.use(requestId);

// Security
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
    contentSecurityPolicy: false,
  })
);

// CORS
const allowedOrigins = [
  /^https?:\/\/([a-z0-9-]+\.)?localhost(:\d+)?$/,
  /^https?:\/\/([a-z0-9-]+\.)?127\.0\.0\.1(:\d+)?$/,
  /\.vercel\.app$/,
  process.env.CLIENT_URL,
];
if (process.env.PLATFORM_DOMAIN) {
  const escapedDomain = process.env.PLATFORM_DOMAIN.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  allowedOrigins.push(new RegExp(`^https?:\\/\\/([a-z0-9-]+\\.)?${escapedDomain}(:\\d+)?$`));
}

app.use(
  cors({
    origin: allowedOrigins.filter(Boolean),
    credentials: true,
  })
);

// Rate limiting (bypass in test environment)
if (process.env.NODE_ENV !== "test") {
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    message: { success: false, message: "Too many requests" },
  });
  app.use(["/api/auth", "/api/platform/auth", "/api/staff/auth", "/api/customer/auth"], authLimiter);
  app.use("/api", rateLimit({ windowMs: 15 * 60 * 1000, max: 200 }));
}

// Body parser & NoSQL query sanitization (after body parsing so req.body is sanitized)
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(mongoSanitize());

// HTTP logging
if (process.env.NODE_ENV !== "test") {
  if (process.env.NODE_ENV === "production" && logger.morganStream?.stream) {
    app.use(morgan("combined", { stream: logger.morganStream.stream }));
  } else {
    app.use(morgan("dev"));
  }
}

// Static files (uploaded images)
app.use("/uploads", express.static(path.join(__dirname, "public/uploads")));

const storefrontController = require("./controllers/storefrontController");
const { requireTenantContext } = require("./middleware/tenantContext");

// Routes — Phase 2 Dedicated Namespaces (Stage 2.3 & Stage 2.6 Storefront Config)
app.use("/api/platform", require("./routes/platform"));
app.use("/api/storefront", require("./routes/storefront"));
app.get("/api/stores/:storeSlug/config", requireTenantContext, storefrontController.getPublicConfig);
app.use("/api/staff/auth", require("./routes/staffAuth"));
app.use("/api/customer/auth", require("./routes/customerAuth"));
app.use("/api/store-admin/staff", require("./routes/storeStaff"));

// Routes — Preserved Business & Legacy Routes
app.use("/api/auth", require("./routes/auth"));
app.use("/api/products", require("./routes/products"));
app.use("/api/categories", require("./routes/categories"));
app.use("/api/cart", require("./routes/cart"));
app.use("/api/orders", require("./routes/orders"));
app.use("/api/reviews", require("./routes/reviews"));
app.use("/api/wishlist", require("./routes/wishlist"));
app.use("/api/admin", require("./routes/admin"));

// Root route — API info
app.get("/", (req, res) =>
  res.json({
    success: true,
    name: "Veyora Multi-Tenant API",
    version: "1.0.0",
    status: "running",
    docs: "/api/health",
  })
);

// Enhanced Health Check endpoint
app.get("/api/health", (req, res) => {
  const dbStates = {
    0: "disconnected",
    1: "connected",
    2: "connecting",
    3: "disconnecting",
  };
  const dbStatus = dbStates[mongoose.connection.readyState] || "unknown";
  const isHealthy = mongoose.connection.readyState === 1;

  res.status(isHealthy ? 200 : 503).json({
    success: isHealthy,
    status: isHealthy ? "healthy" : "degraded",
    timestamp: new Date().toISOString(),
    uptime: Math.floor(process.uptime()),
    database: dbStatus,
    version: "1.0.0",
    environment: process.env.NODE_ENV || "development",
  });
});

// 404
app.use((req, res) => res.status(404).json({ success: false, message: "Route not found" }));

// Error handler
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

if (process.env.NODE_ENV !== "test") {
  app.listen(PORT, () => {
    logger.info(`Veyora Multi-Tenant API running on port ${PORT} in ${process.env.NODE_ENV || "development"} mode`);
    console.log(`
  ╔══════════════════════════════════════════╗
  ║  🏥 Veyora Multi-Tenant API Running      ║
  ║  Port : ${PORT}                            ║
  ║  Mode : ${process.env.NODE_ENV || "development"}               ║
  ╚══════════════════════════════════════════╝
    `);
  });
}

module.exports = app;
