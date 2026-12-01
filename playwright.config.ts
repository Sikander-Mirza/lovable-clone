import { defineConfig, devices } from "@playwright/test";

// Locally, the Supabase variables come from .env.local so the subdomain test can run.
try {
  process.loadEnvFile(".env.local");
} catch {}
const PORT = process.env.E2E_PORT || "3000";

// End-to-end tests drive the real app in Chromium. The AI is mocked (see e2e/helpers.ts), so they
// are fast, free and deterministic. The preview itself still loads Tailwind, Babel and React from
// CDNs, so they need internet access.
export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  expect: { timeout: 45_000 },
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // CI builds first (see .github/workflows/ci.yml), so it can start the production server.
    command: process.env.CI ? "npm start" : `npm run dev -- -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
