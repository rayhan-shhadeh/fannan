import { defineConfig } from '@playwright/test';

// Uses the installed Microsoft Edge (no browser download). Servers are started by e2e/run.mjs.
const viewports = { desktop: { width: 1440, height: 900 }, tablet: { width: 768, height: 1024 }, mobile: { width: 390, height: 844 }, reflow: { width: 320, height: 640 } };

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  outputDir: './e2e/results',
  reporter: [['list'], ['json', { outputFile: 'e2e/results/report.json' }]],
  fullyParallel: true,
  // Many Edge instances against four production servers on one machine starve each other; cap them
  // and allow slow first loads. No retries, so a real failure still fails the run.
  workers: 3,
  timeout: 60_000,
  retries: 0,
  use: { channel: 'msedge', screenshot: 'off' },
  projects: Object.entries(viewports).map(([name, viewport]) => ({ name, use: { viewport } })),
});
