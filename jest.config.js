module.exports = {
  testEnvironment: "jsdom",
  roots: ["<rootDir>/app/javascript", "<rootDir>/test/javascript"],
  testMatch: [
    "**/__tests__/**/*.[jt]s?(x)",
    "**/?(*.)+(spec|test).[jt]s?(x)",
  ],
  // On an idle machine the slowest tests (a whole Layout render, a photo
  // upload round trip) take a few hundred ms. When the machine is busy (other
  // worktrees running bin/ci) the tests in the opening seconds, while every
  // worker boots at once, slow down 10-20x: 2.5-3.8 s each with
  // --maxWorkers=30 and 20 busy processes on 10 cores, over the 5 s default
  // with 60. Their waits are all on state, not time, so
  // a longer timeout only changes how long a real hang takes to report.
  // maxWorkers stays at the default: capping it slows the normal run, and
  // --maxWorkers on the command line would override it anyway.
  testTimeout: 15_000,
  setupFilesAfterEnv: ["<rootDir>/test/javascript/setup.js"],
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/app/javascript/react/$1",
  },
  transform: {
    "^.+\\.[jt]sx?$": "babel-jest",
  },
  collectCoverageFrom: [
    "app/javascript/**/*.{js,ts,tsx}",
    "!app/javascript/**/*.test.*",
    "!app/javascript/**/__tests__/**",
    "!app/javascript/**/*.d.ts",
  ],
};
