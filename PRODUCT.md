# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Static HTML/CSS/vanilla JS in `docs/`, served by GitHub Pages from `main`. No build step. (Owner's choice 2026-12-14; GitHub Pages is kept because the Google OAuth app lists this site as its home page.)

## Users

- **Primary: portfolio visitors.** Recruiters and engineers looking at the owner's work (the owner is a first-year CSE student seeking internships). They skim, and want to know quickly what was built, why, and how hard it was.
- **Secondary: would-be self-hosters.** People with old Android phones who want a private photo cloud. They need an honest picture of what works today and what it takes.

## Product Purpose

drawercloud turns old Android phones into a private, end-to-end encrypted photo cloud: a self-hosted Ente server running natively in Termux on stock Android, reached only over Tailscale, with nightly encrypted backups to a second phone and Google Drive. It exists so the owner can learn real infrastructure by building it, and so others can eventually do the same for free.

The site succeeds when a portfolio visitor understands the project and its difficulty in one scroll, and a self-hoster knows whether their phone would work and where to start.

## Positioning

Runs on phones people already own, on **stock Android with no root**, at **$0**. The hard part (and the story) is keeping Android's OEM background killers from freezing or killing the server; every fix was found and documented the hard way.

## Operating Context

- Two live nodes: an itel A50 (runs the whole Ente stack) and a realme C11 (receives backups).
- Owner uses Ente Photos on their phone and Ente desktop on the PC.
- Source and docs on GitHub: `github.com/Jahin-Tazwar/drawercloud`. Build log in PROGRESS.md, decisions in DECISIONS.md, ops in RUNBOOK.md, backups in BACKUP.md.

## Capabilities and Constraints

- Working today: photo backup and viewing via Ente; Google Takeout import; nightly encrypted DB backup; health alerts via ntfy + healthchecks.io.
- **Not a one-command installer yet.** Setup is the real scripts plus step-by-step docs.
- Next: a storage pool making all phones one storage (Go, in progress), lockdown of sign-ups, an installer.
- The site must keep `index.html` and `privacy.html` at their URLs (Google OAuth app).
- The repo is public: **no real IPs, serials, user IDs, emails, host keys or other people's details** anywhere on the site.

## Brand Commitments

- Name: **drawercloud** (lowercase).
- Voice: **first person**, the owner as builder ("I turned the phones in my drawer…"), matching the owner's NFA project sites (nfa-lang.netlify.app, nfa-gambit.netlify.app) and portfolio (jahintazwar.netlify.app). Plain, honest, specific; no hype.
- Family resemblance with the NFA project sites is wanted.

## Evidence on Hand

- 7-day uptime test (2026-12-07 → 12-14): itel 168 h, 0 gaps over 3 min, max 35.6 °C, rode out two power cuts on battery; realme failed (ColorOS killed Termux while plugged in).
- Power cut 2026-12-08: 6 h 18 min; itel 100% → 86%, every service stayed up.
- ~2,208 photos / 5.2 GB in the owner's library after a 3,888-file Takeout import.
- Cost: $0 (free tiers only).
- OEM fixes documented in README/PROGRESS: Transsion Hiber freezer, wake lock force-removed after ~10 s, ColorOS athena kill, O_TMPFILE blocked by SELinux (`--disableotmp`), CORS preflight from desktop apps, Postgres connection slots.
- No testimonials, users, stars or press exist. Do not invent them.

## Product Principles

1. Honest over impressive: show failures (the realme) next to wins.
2. Private by construction: encrypted before it leaves your device; nothing exposed to the internet.
3. Use what's in the drawer: stock Android, no root, no new hardware, no money.
4. Understand every layer: built step by step, each fix explained.
