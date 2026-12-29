// Cypress — same specs against production V1 (read-only) and local V2.
//
//   npm run cy:prod    → https://meal-planner.ro   (TARGET=prod: read-only, API stubbed, no writes)
//   npm run cy:local   → http://127.0.0.1:4173     (TARGET=local: scripts/dev/static-server.mjs)
//
// Every /api/* call is answered by cy.intercept stubs (cypress/support/e2e.js):
// nothing reaches Supabase, Stripe, OpenAI or the analytics endpoint, in either target.
import { defineConfig } from 'cypress';

const target = process.env.TARGET === 'prod' ? 'prod' : 'local';
// CY_BASE_URL: a Preview deployment (run-catalog-e2e.mjs --preview); never production
if (/(^|[/.])meal-planner\.ro/.test(process.env.CY_BASE_URL || '')) throw new Error('CY_BASE_URL is for Preview only');
const baseUrl = process.env.CY_BASE_URL || (target === 'prod' ? 'https://meal-planner.ro' : `http://127.0.0.1:${process.env.PORT || 4173}`);

export default defineConfig({
  e2e: {
    baseUrl,
    specPattern: 'cypress/e2e/**/*.cy.js',
    supportFile: 'cypress/support/e2e.js',
    viewportWidth: 1280,
    viewportHeight: 900,
    defaultCommandTimeout: 10000,
    pageLoadTimeout: 60000,
    video: false,
    screenshotOnRunFailure: true,
    screenshotsFolder: process.env.CY_SHOTS || `cypress/results/${target}/screenshots`,
    // CY_SHOTS (run-catalog-e2e.mjs): several browsers at once, each with its own folder
    ...(process.env.CY_SHOTS ? { downloadsFolder: `${process.env.CY_SHOTS}/downloads`, trashAssetsBeforeRuns: false, specPattern: "cypress/pro/*.cy.js" } : {}),
    // One retry in run mode absorbs network blips on the public site; a real
    // defect fails twice and is reported.
    // QA-007: CY_RETRIES (set by run-cypress.mjs --retries N) overrides it, so
    // acceptance runs can prove a suite is green with no retries at all.
    retries: process.env.CY_RETRIES !== undefined && process.env.CY_RETRIES !== ''
      ? Number(process.env.CY_RETRIES) : { runMode: 1, openMode: 0 },
    env: { target },
  },
});
