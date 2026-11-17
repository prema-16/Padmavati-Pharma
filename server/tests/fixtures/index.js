/**
 * Shared test data builders.
 * Returns plain objects (not Mongoose documents) for use in test setup.
 */
const { faker } = require("@faker-js/faker");

const buildUser = (overrides = {}) => ({
  name: faker.person.fullName(),
  email: faker.internet.email().toLowerCase(),
  password: "Password123!",
  role: "customer",
  isActive: true,
  isEmailVerified: true,
  tokenVersion: 0,
  ...overrides,
});

const buildProduct = (categoryId, overrides = {}) => ({
  name: faker.commerce.productName(),
  description: faker.commerce.productDescription(),
  category: categoryId,
  manufacturer: faker.company.name(),
  expiryDate: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
  mrp: parseFloat(faker.commerce.price({ min: 10, max: 500 })),
  distributorPrice: parseFloat(faker.commerce.price({ min: 5, max: 400 })),
  stock: 100,
  isActive: true,
  gstPercentage: 12,
  prescriptionRequired: false,
  ...overrides,
});

const buildCategory = (overrides = {}) => ({
  name: faker.commerce.department() + faker.string.alphanumeric(4),
  description: faker.lorem.sentence(),
  isActive: true,
  ...overrides,
});

const buildShippingAddress = (overrides = {}) => ({
  companyName: faker.company.name(),
  contactPerson: faker.person.fullName(),
  phone: "9876543210",
  street: faker.location.streetAddress(),
  city: faker.location.city(),
  state: faker.location.state(),
  zipCode: "400001",
  country: "India",
  ...overrides,
});

module.exports = { buildUser, buildProduct, buildCategory, buildShippingAddress };
