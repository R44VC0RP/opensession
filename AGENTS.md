# AGENTS.md

## Project Structure

This is a Next.js web application that serves as a viewer for OpenCode sessions.

```
opensession/
├── app/                    # Next.js App Router
│   ├── api/               # API routes
│   │   ├── messages/      # Message endpoints
│   │   ├── projects/      # Project endpoints
│   │   ├── search/        # Search endpoint
│   │   └── sessions/      # Session endpoints
│   ├── globals.css        # Global styles
│   ├── layout.tsx         # Root layout
│   └── page.tsx           # Main page
├── bin/
│   └── cli.js             # CLI entry point for npx/global install
├── lib/
│   └── storage.ts         # Storage layer for reading OpenCode data
├── tests/
│   ├── fixtures/          # Test data fixtures
│   └── navigation.spec.ts # Playwright tests
├── package.json
├── playwright.config.ts
└── tsconfig.json
```

## Commands

### Development

```bash
npm install          # Install dependencies
npm run dev          # Start dev server on port 3456
npm run build        # Build for production
npm run start        # Start production server on port 3456
```

### Testing

```bash
npm run test         # Run Playwright tests
npm run test:ui      # Run tests with Playwright UI
npm run test:headed  # Run tests in headed browser mode
npm run test:server  # Start dev server with test fixtures (uses PORT env var, defaults to 9876)
```

### Linting

No dedicated lint command is configured. TypeScript type checking is performed during build:

```bash
npm run build        # Runs TypeScript compilation and Next.js build
```
