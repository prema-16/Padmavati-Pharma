const dns = require("dns");
dns.setServers(["8.8.8.8", "8.8.4.4", "1.1.1.1"]);
dns.setDefaultResultOrder("ipv4first");

require("dotenv").config();
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const connectDB = require("./config/db");
const logger = require("./utils/logger");

const User = require("./models/User");
const Category = require("./models/Category");
const Product = require("./models/Product");

// HARD SAFETY GUARD: Never run in production or without explicit legacy demo opt-in
if (process.env.NODE_ENV === "production") {
  console.error("FATAL: Seeder execution blocked in production environment (Rule 2 violation).");
  process.exit(1);
}

if (!process.argv.includes("--confirm-legacy-demo-seed")) {
  console.error(
    "DISABLED / LEGACY DEMO SEEDER: Padmavati Pharma is not Tenant #1 under Stage 2.7 clean-platform policy.\n" +
      "Refusing to seed legacy single-tenant demo records without --confirm-legacy-demo-seed."
  );
  process.exit(1);
}

connectDB();

const seed = async () => {
  try {
    const isUnsafeRequested = process.argv.includes("--seed-unsafe");

    if (isUnsafeRequested) {
      console.warn("⚠️  Destructive seed requested via --seed-unsafe flag.");
      await User.deleteMany({});
      await Category.deleteMany({});
      await Product.deleteMany({});
      console.log("🗑️  Cleared existing data (dev-only)");
    } else {
      console.log("ℹ️  Running in safe additive mode (no existing data will be deleted).");
    }

    // 1. Users — Additive upsert (requires explicit local env variables; zero hardcoded credentials)
    const demoPassword = process.env.SEED_DEMO_PASSWORD;
    if (!demoPassword) {
      throw new Error("SEED_DEMO_PASSWORD environment variable is required to seed legacy demo accounts.");
    }
    const seedUsers = [
      { name: "Demo Owner", email: process.env.SEED_OWNER_EMAIL || "owner@example.invalid", password: await bcrypt.hash(demoPassword, 12), role: "owner", companyName: "Demo Pharmacy HQ", licenseNumber: "LIC-OWNER-001", phone: "9000000001", isEmailVerified: true, isActive: true },
      { name: "Demo Staff", email: process.env.SEED_STAFF_EMAIL || "staff@example.invalid", password: await bcrypt.hash(demoPassword, 12), role: "staff", companyName: "Demo Pharmacy HQ", licenseNumber: "LIC-STAFF-001", phone: "9000000002", isEmailVerified: true, isActive: true },
      { name: "Demo Customer", email: process.env.SEED_CUSTOMER_EMAIL || "customer@example.invalid", password: await bcrypt.hash(demoPassword, 12), role: "customer", companyName: "Demo Customer Store", licenseNumber: "LIC-CUST-001", phone: "9000000003", isEmailVerified: true, isActive: true },
    ];

    for (const u of seedUsers) {
      const exists = await User.findOne({ email: u.email });
      if (!exists) {
        await User.create(u);
      }
    }
    console.log("✅ Users checked/seeded");

    // 2. Categories — Additive upsert
    const seedCategories = [
      { name: "Tablets", description: "Pharmaceutical tablets", isActive: true },
      { name: "Capsules", description: "Capsule medications", isActive: true },
      { name: "Syrups", description: "Liquid medications", isActive: true },
      { name: "Injections", description: "Injectable medications", isActive: true },
      { name: "Surgical Products", description: "Surgical supplies", isActive: true },
      { name: "Medical Equipment", description: "Medical devices", isActive: true },
      { name: "Personal Care", description: "Personal healthcare", isActive: true },
    ];

    for (const c of seedCategories) {
      const exists = await Category.findOne({ name: c.name });
      if (!exists) {
        await Category.create(c);
      }
    }
    console.log("✅ Categories checked/seeded");

    const categories = await Category.find();
    const c = (name) => categories.find((x) => x.name === name)?._id;

    // 3. Products — Additive upsert
    const seedProducts = [
      { name: "Paracetamol 500mg", description: "Pain reliever and fever reducer.", manufacturer: "PharmaCorp Ltd", batchNumber: "BATCH-001", expiryDate: new Date("2026-12-31"), mrp: 50, distributorPrice: 35, stock: 500, prescriptionRequired: false, gstPercentage: 12, category: c("Tablets"), medicalUsage: "Fever and pain", dosage: "1-2 tabs every 6 hrs", isActive: true },
      { name: "Amoxicillin 500mg", description: "Antibiotic for bacterial infections.", manufacturer: "MediLife Pharma", batchNumber: "BATCH-002", expiryDate: new Date("2026-10-31"), mrp: 120, distributorPrice: 85, stock: 300, prescriptionRequired: true, gstPercentage: 12, category: c("Capsules"), medicalUsage: "Bacterial infections", dosage: "1 cap 3x daily", isActive: true },
      { name: "Cough Syrup 100ml", description: "Relieves cough and throat irritation.", manufacturer: "HealthCare Pharma", batchNumber: "BATCH-003", expiryDate: new Date("2026-06-30"), mrp: 80, distributorPrice: 55, stock: 200, prescriptionRequired: false, gstPercentage: 12, category: c("Syrups"), medicalUsage: "Cough & cold", dosage: "10ml 3x daily", isActive: true },
      { name: "Insulin Injection 100IU", description: "Insulin for diabetes management.", manufacturer: "DiabetCare Inc", batchNumber: "BATCH-004", expiryDate: new Date("2026-08-31"), mrp: 450, distributorPrice: 380, stock: 150, prescriptionRequired: true, gstPercentage: 12, category: c("Injections"), medicalUsage: "Diabetes", dosage: "As prescribed", isActive: true },
      { name: "Surgical Gloves 100 pairs", description: "Sterile latex surgical gloves, medium.", manufacturer: "SurgiTech Ltd", batchNumber: "BATCH-005", expiryDate: new Date("2027-12-31"), mrp: 800, distributorPrice: 650, stock: 100, prescriptionRequired: false, gstPercentage: 18, category: c("Surgical Products"), medicalUsage: "Surgical use", dosage: "Single use", isActive: true },
      { name: "Digital Thermometer", description: "Fast accurate LCD digital thermometer.", manufacturer: "MediTech Devices", batchNumber: "BATCH-006", expiryDate: new Date("2030-12-31"), mrp: 250, distributorPrice: 180, stock: 250, prescriptionRequired: false, gstPercentage: 18, category: c("Medical Equipment"), medicalUsage: "Temperature", dosage: "As needed", isActive: true },
      { name: "Hand Sanitizer 500ml", description: "70% alcohol-based sanitizer. Kills 99.9% germs.", manufacturer: "HygienePlus", batchNumber: "BATCH-007", expiryDate: new Date("2026-12-31"), mrp: 150, distributorPrice: 100, stock: 400, prescriptionRequired: false, gstPercentage: 18, category: c("Personal Care"), medicalUsage: "Hand hygiene", dosage: "Apply as needed", isActive: true },
      { name: "Vitamin C 500mg", description: "Immune system support antioxidant supplement.", manufacturer: "NutriHealth", batchNumber: "BATCH-008", expiryDate: new Date("2027-06-30"), mrp: 200, distributorPrice: 140, stock: 350, prescriptionRequired: false, gstPercentage: 12, category: c("Tablets"), medicalUsage: "Vitamin C supplement", dosage: "1 tab daily", isActive: true },
    ];

    for (const p of seedProducts) {
      if (p.category) {
        const exists = await Product.findOne({ name: p.name });
        if (!exists) {
          await Product.create(p);
        }
      }
    }
    console.log("✅ Products checked/seeded");

    console.log("\n🎉 Database seed verification complete!\n");
    process.exit(0);
  } catch (err) {
    console.error("❌ Seeding failed:", err.message);
    process.exit(1);
  }
};

seed();
