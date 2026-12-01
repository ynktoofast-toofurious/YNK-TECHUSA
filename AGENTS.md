# Rules for AI assistants (Claude, ChatGPT, Codex)

The owner develops the YNK Tech Hub in VS Code. Claude and ChatGPT have the same push authority as VS Code:
they may push directly to `main`. Every push to `main` deploys the live site within minutes, so treat each push as a release.

## How to contribute
1. Push small, finished changes directly to `main`. For larger or uncertain work, use a branch named
   `claude/<short-topic>`, `chatgpt/<short-topic>` or `codex/<short-topic>`. The owner pushes those live (or reverts
   any change on `main`) from the Site changes tab in YNK Staging, so a pull request is optional.
2. One topic per commit or pull request. Explain what changed and why in the message.
3. Never force-push, rewrite or delete `main`, and never re-run checks to get around a failure.
4. Never put tokens, keys, passwords, sheet IDs of private data, or personal data in code, commits or pull requests.
5. If a push breaks the deploy, fix it or revert it right away.

## Scope
| Area | Assistant may |
| --- | --- |
| `ynk-react/public/intelligence/**` | Add or update article content and images (must pass `npm run validate:intelligence`) |
| `integrations/google-apps-script/*.gs`, `*.html` | Change staging and publishing code (goes live only when the owner runs `npm run gas:push`) |
| `ynk-react/scripts/intelligence.mjs` | Change the validator |
| Anything else in `ynk-react/src/**`, other folders | Change directly |
| `.github/**`, `AGENTS.md`, `CLAUDE.md`, `ynk-react/vite.config.js` (CSP), `ynk-react/src/main.jsx`, `ynk-react/src/config/**`, `appsscript.json`, `.clasp*`, `Private.gs`, `Admin/**`, `CNAME`, `lambda/**`, `*.ps1`, `package.json`, `package-lock.json`, `.env*`, `.gitignore` | Never. These are owner-only. A deploy that includes them from any account other than the owner's fails |

## Content rules
- Articles normally flow from Google Drive (EN/FR/ES HTML trio) through YNK Staging, which converts them to
  `ynk-react/public/intelligence/articles/<slug>/{meta,en,fr,es}.json`. Prefer adding HTML trios to Drive over writing JSON by hand.
- Every article needs EN, FR and ES editions. No em dashes (U+2014) and no emoji anywhere in site copy.
- Images must be rights-cleared (credit required) or linked to their source, never copied.
- Editorial notes for staging (asset IDs, registry links, image guidance, test notes) go inside `<aside class="ynk-internal">...</aside>` or HTML comments. Staging drops them; anything else in the body is published.
- Clearly label proposals and prototypes as proposals; never present them as announced or deployed.
- Public research must be complete on its own; do not add proprietary YNK solutions to articles.
- YNK Solutions: only `ynk-react/public/intelligence/solutions/<id>/preview.json` (title, problem, objective, audience,
  status, related articles) is ever committed. The full solution (framework, architecture, roadmap, costs, models)
  stays in the private Drive folder and must never be added to this public repository, its history, or any pull request.

## Apps Script
Merged changes under `integrations/google-apps-script/` do not go live by themselves. The owner reviews them and
deploys from VS Code with `npm run gas:push`. Do not change OAuth scopes or web app access in `appsscript.json`.

## Before pushing or opening a pull request
From `ynk-react/`: `npm run validate:intelligence`, `npm run lint` (no new errors), `npm run build`.
