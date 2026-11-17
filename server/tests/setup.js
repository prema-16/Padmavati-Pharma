/**
 * Jest Global Setup — runs once before all tests.
 * Starts a MongoMemoryServer with replica set support (required for transactions).
 */
const { MongoMemoryReplSet } = require("mongodb-memory-server");

module.exports = async function globalSetup() {
  const replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1 },
  });
  const uri = replSet.getUri();
  process.env.MONGO_URI = uri;
  // Store instance for teardown
  global.__MONGOD__ = replSet;
  process.env.NODE_ENV = "test";
};
