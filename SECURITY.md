# Security policy

Anchor is a static, client-side web app. There is no backend, no accounts, and no server-side TeX.

## What stays in your browser

- **Diagrams** are autosaved to IndexedDB in your browser.
- **Share links** carry the diagram compressed in the URL *hash* (`#d=…`). Browsers never send the hash to a server.
- **AI API keys** (optional, bring-your-own) are stored only in IndexedDB. They are sent directly from your browser to the provider you choose (`api.anthropic.com` or `api.openai.com`) and are never logged, put in URLs or share links, or sent anywhere else.
- **Analytics** (Vercel Web Analytics, on the hosted site only) is cookie-free, records the page path without the hash, and is disabled when Do-Not-Track or Global Privacy Control is set, or when `localStorage["anchor:no-analytics"] = "1"`.

## Hardening

- Node labels are rendered with KaTeX in `trust: false` mode. User text is never inserted as raw HTML.
- A Content Security Policy restricts network access to our own origin, the two AI providers and the analytics endpoint. `object-src 'none'` and `frame-ancestors 'none'` are set. Inline scripts are allowed because the pages are pre-rendered statically (see `next.config.ts` for the trade-off).
- The parser never evaluates code. `\foreach` expansion and share-link sizes are capped.

## Reporting a vulnerability

Please **don't** open a public issue. Use GitHub's private vulnerability reporting on this repository ("Security" → "Report a vulnerability"). We aim to acknowledge reports within 5 working days.
