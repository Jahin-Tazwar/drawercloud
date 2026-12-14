# Design: the drawercloud project site

**Date:** 2026-12-14 · **Status:** approved by the owner 2026-12-14 · **Lives in:** `docs/` (GitHub Pages)

## 1. Intent

Replace the plain text home page at `docs/index.html` with a site that matches the owner's other project sites (nfa-lang, nfa-gambit) in quality and family resemblance.

**Who it's for (owner, 2026-12-14): both.**
- **Portfolio visitors** (recruiters, engineers) should come away knowing what was built, why, and how hard the hardware fought back.
- **People who might run it** should get an honest picture: it works as a personal setup, it is not a one-command installer yet, and here is what you'd need and where the guides are.

## 2. Goals, non-goals, anti-goals

**Goals**
1. The same family as the NFA sites: dark theme, a monospace headline in the "I built X to learn how…" voice, something alive in the hero, Why → How it works → Journey → What's next → Source.
2. Clear for both audiences, with the showcase leading.
3. Works on phones as well as desktop; respects `prefers-reduced-motion`; accessible (contrast, keyboard, semantic structure).

**Non-goals**
- A real installer, docs site or download page (the installer doesn't exist yet).
- A live connection to the real nodes. Everything shown is illustrative.

**Anti-goals (a failure even if it looks good)**
- **Any real private data on the page**: tailnet/LAN IPs, device serials, Ente user IDs, emails, host keys, names of the other user. The repo is public. Placeholder values only.
- Breaking the Google OAuth app: `index.html` and `privacy.html` must stay at the same URLs, and the privacy text must keep the same meaning.
- Overselling: claiming it's ready to install, or hiding the realme failure.
- Template "AI-made" look: purple gradients, glow blobs, emoji labels.

## 3. Constraints

- GitHub Pages serves `docs/` from `main`. No build step, no CI.
- Static HTML/CSS/vanilla JS. Any library is vendored into `docs/` (no runtime CDN dependency) or avoided.
- Fonts: self-hosted or system stacks; no tracking third-party requests on a page whose privacy policy says nothing is collected.

## 4. Approaches

1. **Plain static files in `docs/`, no build (chosen).** Same hosting, same URLs, nothing to break. Portable to Netlify later as-is.
2. Astro/Vite + a GitHub Action. Nicer to grow, but adds a pipeline whose failure takes down the page Google checks.
3. Move to Netlify like the other sites. Changes the OAuth app's listed home page; may trigger a Google re-review.

The owner asked whether GitHub Pages limits the "wow" factor. It doesn't: all effects run in the browser. Netlify's extras (previews, forms, functions, custom headers) aren't needed.

## 5. The page, top to bottom

1. **Nav:** `drawercloud` wordmark · Why · How it works · Journey · Run your own · Source on GitHub.
2. **Hero:** typed headline: "I turned the old phones in my drawer into a private photo cloud." One-paragraph summary. Buttons: "See how it works", "Run your own". Alive element: a scrolling heartbeat log in the real `heartbeat.csv` format (time, battery %, temp °C, plug, net, wake lock) for two nodes, placeholder values, including a power-cut moment where the plug flips to battery and back.
3. **Numbers strip:** 168 h with no gaps (itel) · 2 power cuts ridden out · ~2,200 photos · $0 a month.
4. **Why build it / the rules:** learning by building; no root, stock Android; nothing exposed to the internet; free tiers only; encrypted before it leaves your device.
5. **How it works: "One photo, followed through the system":** step-through (sticky on desktop, stacked on mobile): phone encrypts → Tailscale → museum (Ente server) + Postgres → versitygw writes to disk → nightly encrypted backup to the second phone and Google Drive.
6. **Journey: "The phones fought back":** cards, each symptom → cause → fix: Transsion Hiber freezer; wake lock force-removed after 10 s; ColorOS athena kill; O_TMPFILE blocked by SELinux; CORS preflight; Postgres connection slots.
7. **Run your own:** an "early" notice; what you need (2 Android phones, chargers that stay plugged in, a free Tailscale account, ~an afternoon); "Will my phone work?" table (itel/Transsion: works with one switch; realme/ColorOS: partial, killed while plugged in; others: untested); links to the guides/scripts in the repo; "Watch the repo for the installer".
8. **What's next:** storage pool (two phones, one storage), lockdown, installer.
9. **Footer:** source · privacy policy · built by Jahin Tazwar (link to portfolio).

`privacy.html` gets the same look; the text stays as it is.

## 6. Left to the builder

Accent colour, typefaces (within the family look), exact motion, illustrations, and copy wording, all subject to the anti-goals above.
