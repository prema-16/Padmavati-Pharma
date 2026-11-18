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
app.use(mongoSanitize());

// CORS
app.use(
  cors({
    origin: [
      "http://localhost:5173",
      "http://localhost:5174",
      "http://localhost:5175",
      "https://padmavati-pharma-e5mzwqqo9-premanand-londhe-s-projects.vercel.app",
      /\.vercel\.app$/,
      process.env.CLIENT_URL,
    ].filter(Boolean),
    credentials: true,
  })
);

// Rate limiting (bypass in test environment)
if (process.env.NODE_ENV !== "test") {
  app.use(
    "/api/auth",
    rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 20,
      message: { success: false, message: "Too many requests" },
    })
  );
  app.use("/api", rateLimit({ windowMs: 15 * 60 * 1000, max: 200 }));
}

// Body parser
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));

// HTTP logging
if (process.env.NODE_ENV !== "test") {
  if (process.env.NODE_ENV === "production" && logger.stream) {
    app.use(morgan("combined", { stream: logger.stream }));
  } else {
    app.use(morgan("dev"));
  }
}

// Static files (uploaded images)
app.use("/uploads", express.static(path.join(__dirname, "public/uploads")));

// Routes — Phase 2 Dedicated Namespaces (Stage 2.3)
app.use("/api/platform", require("./routes/platform"));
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
    name: "Padmavati Pharma API",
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
    logger.info(`Padmavati Pharma API running on port ${PORT} in ${process.env.NODE_ENV || "development"} mode`);
    console.log(`
  ╔══════════════════════════════════════════╗
  ║  🏥 Padmavati Pharma API Running        ║
  ║  Port : ${PORT}                            ║
  ║  Mode : ${process.env.NODE_ENV || "development"}               ║
  ╚══════════════════════════════════════════╝
    `);
  });
}

module.exports = app;
