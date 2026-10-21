# JavaScript Tests

Jest tests for the React front end in `app/javascript/react/`.

## Setup

Install dependencies:

```bash
npm install
```

## Running Tests

Run all tests:
```bash
npm test
```

Run tests in watch mode:
```bash
npm run test:watch
```

Run tests with coverage:
```bash
npm run test:coverage
```

## Test Structure

- `components/` - React component tests (e.g. `ImageDialog.test.tsx`)
- `hooks/` - Trix editor hook tests (`useTrixShortcuts`, `useTrixToolbar`)
- `utils/` - Utility tests (e.g. browser detection)
- `setup.js` - Jest setup loaded before every test file

Tests can also live next to the code under `app/javascript/` as `*.test.ts(x)`.
