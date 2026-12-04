# Week 12 simulation: Research and recommendation summary, Lagos to Abuja

A static site on Netlify. Functions v2, Blobs, Forms. No build step. No database.

## Deploy

1. Create a Netlify site from this folder. Publish folder is `public`. Functions are in `netlify/functions`.
2. Set two environment variables on the site:
   - `SESSION_SECRET`: 16 characters or more.
   - `ASSESSOR_PASSCODE`: 16 characters or more.
3. Turn on form detection once in the site's Forms tab. After the first test submission, confirm the row sits under Verified submissions.
4. Confirm the account is on a credit based plan. A legacy account allows 100 form submissions per site per month.

## Use

- Learners open the site root. Three attempts each. Same name and email each time.
- The assessor opens `/assessor`, signs in with the passcode and chooses Export all. The CSV has 42 columns. The checkbox adds open drafts and a status column.

## Change the week

All week specific text is in `public/data.js`. Limits and lists the server checks are in `netlify/lib/schema.mjs`. A test keeps the two in step.

## Cost

Netlify credit rates used (Free, Personal and Pro credit plans): bandwidth 20 per GB, web requests 2 per 10,000, compute 10 per GB hour, production deploy 15, forms free. Functions run at 1 GB. Netlify lists no credit charge for Blobs.

For 30 learners at 3 full attempts each:

- Average case, measured with real browsers: about 3.8 credits, 18.8 with the first deploy.
- Worst case, every learner editing nonstop for 90 minutes with every call billed at 0.5 s: about 60 credits, 75 with the first deploy.

Every redeploy adds 15. Run `node test/simulate-worst.mjs` for the worst case. The average case needs Playwright: `node test/simulate-cohort.mjs`.

## Tests

`node test/run.mjs` runs 26 logic checks with no network. The browser files in `test/` need Playwright and a local Chromium. Edit the path at the top of `test/browser-lib.mjs` to match your install.

`node test/browser-text.mjs` reads every learner screen and dialog in three frame sizes, plus every phrase written in `public/app.js` and `public/data.js`. It fails on simulation or fiction notices, timing advice, hints under lists, answer or marking words, dashes, hyphens and wrong spellings. Run it after any text change.

## Files that must stay together

- `public/fonts/plex-sans-var.woff2` and `public/fonts/OFL.txt`. The font is IBM Plex Sans under the SIL Open Font License 1.1. The internal name is changed to Desk Sans Var.
- If you change `public/art.js`, rename it and update `index.html` and `netlify.toml`. It is cached for one year.
