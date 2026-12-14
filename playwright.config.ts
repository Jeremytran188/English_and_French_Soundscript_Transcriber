import { defineConfig, devices } from "@playwright/test";

const url = "http://127.0.0.1:3100";
const browsers = [
  { name: "chromium", use: { ...devices["Desktop Chrome"] } },
  { name: "firefox", use: { ...devices["Desktop Firefox"] } },
  { name: "webkit", use: { ...devices["Desktop Safari"] } },
  { name: "chrome", use: { ...devices["Desktop Chrome"], channel: "chrome" } },
  { name: "edge", use: { ...devices["Desktop Edge"], channel: "msedge" } },
];

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 60_000,
  workers: 1,
  use: { baseURL: url, trace: "retain-on-failure" },
  projects: process.env.PLAYWRIGHT_ALL_BROWSERS ? browsers : [browsers[0]],
  webServer: {
    command: "node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3100",
    url,
    timeout: 60_000,
  },
});
