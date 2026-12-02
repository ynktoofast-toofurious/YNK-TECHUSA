# React + Vite

## Idea Studio: Google sign-in and Drive templates

Prototype creation and refinement require a server-verified sign-in session.
The project brief remains public. A silent demo video above the sign-in shield
is served from `public/assets/idea-studio-demo.mp4`, with muted inline autoplay,
looping and no visible playback controls. Click/tap or focus the video and press
Space/Enter to pause or resume. The 1200 x 1080 edit removes the
original recording's empty side margins and fills the demo card for readability.
Keep that 10:9 framing when replacing the walkthrough.

The sign-in panel uses the YNK cyan/glass treatment around Google's official
dark, pill-shaped button; the Google-rendered branding remains unchanged.

Owner setup (required before this feature can be used):

1. Create a Google OAuth **Web application** client. Add the production site
   origin and the actual local development origin to its authorized JavaScript
   origins. Configure the consent screen and test users as needed. No client
   secret is used by this integration.
2. In Apps Script **Project Settings > Script Properties**, set
   `STUDIO_GOOGLE_CLIENT_ID` to that public client ID, and
   `STUDIO_ASSET_FOLDER_ID` to the ID of the approved HTML asset folder.
   Keep the folder ID out of the repository. The Apps Script deployment owner
   must have read access to that folder; visitors need no Drive access.
3. Use a dedicated folder of rights-cleared, non-confidential standalone HTML
   files with inline CSS. Only top-level `.html` / `.htm` files up to 100 KB are
   candidates, with at most 100 total files in the folder. Use descriptive
   filenames such as `bakery-menu.html` or `consulting-agency.html`.
   Selection ranks filename keyword matches against the idea, breaking ties
   alphabetically. The chosen file is sanitized and supplied to the existing
   AI generator as an adaptation reference; refinements use the current preview.
   Templates are translated into the YNK kit, not executed or reproduced exactly.
   External scripts, stylesheets and images are not imported. This reuses design
   structure; it does not guarantee fewer output tokens or lower AI costs.
4. The owner must update the production CSP in `vite.config.js` to permit Google
   Identity Services: `https://accounts.google.com/gsi/client` in `script-src`,
   `https://accounts.google.com/gsi/style` in `style-src`, and
   `https://accounts.google.com/gsi/` in both `connect-src` and `frame-src`.
   Keep the existing sources and restrictions. Do not enable inline scripts or
   unrestricted Google domains. The assistant does not edit this owner-only file.
5. Review and deploy Apps Script using the owner workflow (`npm run gas:push`
   and update the existing web-app deployment). Deploy the frontend with the
   owner-applied CSP change. Test with an authorized Google account.

Google sign-up/sign-in is available from the hamburger menu and Start a Project.
Both entry points share one account session, so signed-in
visitors can create immediately without signing in again. The greeting uses the
verified email prefix, not a visitor-supplied name.

The server verifies Google's audience, issuer, expiration and verified-email
status, then issues an opaque 30-day session token. Only that token is saved in
this device's localStorage; Google ID tokens and profile details are not persisted
in the browser. Script Properties hold the session token hash, hashed account ID,
email-derived greeting, OAuth audience and expiration. No raw session token or
full email address is stored server-side. Expired records are removed at sign-in;
storage is capped at 500 active device sessions. Sign-out revokes the server record
and clears this device's stored token. Other open tabs synchronize through storage
events, and every returning session is verified before showing the signed-in UI.
Signing out or expiration closes the editor; existing browser-session drafts remain.

Persistent bearer tokens in this static frontend are readable by same-origin
JavaScript, so maintain the strict CSP and never add untrusted scripts. The UI
warns visitors to sign out on shared devices. Google OAuth origin errors must
still be corrected in Google Cloud; persistence does not bypass Google's checks.
Deploy the new Apps Script session endpoints before publishing this frontend.
Missing or inaccessible templates produce an explicit error, not a silent
generation-from-scratch fallback. Source templates are sent to the configured
OpenAI service, so this folder must never contain private solutions or other
confidential material.

Backend regression tests, from the repository root:
`node --test integrations\tests\studio.test.cjs`.

## Article charts

The article renderer draws native charts only for `type: "chart"` blocks, not
ordinary tables. Drive HTML exports need the Interactive charts setting enabled
in YNK Staging (`RICH_BLOCKS`) and tables with supported `data-ynk-chart`,
`data-title`, and `data-source` attributes. Inspect the exported EN/FR/ES JSON
before publishing: all editions must contain the intended chart blocks.
Enabling the setting does not change already-published JSON; re-export the same
article slug to update it. Redeploying unchanged table blocks cannot restore charts.

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.
