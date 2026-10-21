module.exports = {
  testEnvironment: "jsdom",
  roots: ["<rootDir>/app/javascript", "<rootDir>/test/javascript"],
  testMatch: [
    "**/__tests__/**/*.[jt]s?(x)",
    "**/?(*.)+(spec|test).[jt]s?(x)",
  ],
  setupFilesAfterEnv: ["<rootDir>/test/javascript/setup.js"],
  transform: {
    "^.+\\.[jt]sx?$": "babel-jest",
  },
  collectCoverageFrom: [
    "app/javascript/**/*.js",
    "!app/javascript/**/*.test.js",
    "!app/javascript/**/__tests__/**",
  ],
};
