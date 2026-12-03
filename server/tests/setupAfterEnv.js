const mongoose = require("mongoose");
const { MongoMemoryReplSet } = require("mongodb-memory-server");
const { clearTenantCache } = require("../utils/tenantResolution");

let replSet;

beforeAll(async () => {
  process.env.NODE_ENV = "test";
  process.env.JWT_SECRET = "test-jwt-secret-do-not-use-in-production";
  process.env.JWT_EXPIRE = "1h";

  replSet = await MongoMemoryReplSet.create({
    instanceOpts: [
      {
        launchTimeout: 30000,
      },
    ],
    binary: {
      version: "7.0.14",
    },
    replSet: { count: 1 },
  });
  const uri = replSet.getUri();
  process.env.MONGO_URI = uri;

  await mongoose.connect(uri);
}, 120000);

afterAll(async () => {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  if (replSet) {
    await replSet.stop();
  }
}, 30000);

afterEach(async () => {
  clearTenantCache();
  if (mongoose.connection.readyState === 1) {
    const collections = mongoose.connection.collections;
    for (const key in collections) {
      await collections[key].deleteMany({});
    }
  }
});
