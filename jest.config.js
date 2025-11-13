module.exports = {
  testEnvironment: "jsdom",
  roots: ["<rootDir>/app/javascript", "<rootDir>/test/javascript"],
  testMatch: ["**/__tests__/**/*.js", "**/?(*.)+(spec|test).js"],
  moduleNameMapper: {
    "^utils/(.*)$": "<rootDir>/app/javascript/utils/$1",
    "^controllers/(.*)$": "<rootDir>/app/javascript/controllers/$1",
  },
  setupFilesAfterEnv: ["<rootDir>/test/javascript/setup.js"],
  transform: {
    "^.+\\.js$": "babel-jest",
  },
  collectCoverageFrom: [
    "app/javascript/**/*.js",
    "!app/javascript/**/*.test.js",
    "!app/javascript/**/__tests__/**",
  ],
};
