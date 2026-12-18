# drawercloud

Turn the old Android phones in your drawer into a private, end-to-end encrypted photo cloud.

- **Storage nodes:** old Android phones running Termux. Stock Android is supported, so no root and no custom ROM is required.
- **Photos app:** [Ente](https://ente.io), self-hosted. Its server (museum) and Postgres run on the phone, with an S3 gateway ([versitygw](https://github.com/versity/versitygw)) storing the encrypted files.
- **Access:** private networking over [Tailscale](https://tailscale.com). Nothing is exposed to the public internet.
- **Cost:** zero. Free tiers only, no PC needed at runtime.

**Status:** early development, as a working personal setup.
- One node runs the whole Ente stack: an itel A50 (Android 14 Go, 4 GB RAM).
- A realme C11 (Android 10) receives the backups.
- Both run unattended, survive reboots, back up nightly and alert when something breaks.
- **This is not yet a one-command installer.** The scripts are the real ones from that setup, documented step by step in the files below.

## What's in here

| Path | What it is |
|---|---|
| `node/phase0/` | Keeping Termux alive on aggressive OEM ROMs: boot script, heartbeat logger with wake-lock repair, uptime checker, realme debloat list |
| `node/phase1/` | The Ente stack: Postgres setup, versitygw + museum build/config/supervisor, SSH config, nightly encrypted backups, health checks and alerts |
| [PROGRESS.md](PROGRESS.md) | The build log: every step, every OEM quirk found, and how it was fixed |
| [DECISIONS.md](DECISIONS.md) | Settled design decisions and why |
| [ROADMAP.md](ROADMAP.md) | What comes next, in order, including planned features |
| [RUNBOOK.md](RUNBOOK.md) | Day-to-day operation: what each alert means and what to do, restarts, updates, adding a node |
| [BACKUP.md](BACKUP.md) | What is backed up where, the restore drill, disaster recovery |
| [RESEARCH.md](RESEARCH.md), [RESEARCH-2.md](RESEARCH-2.md) | Background research: keeping Android nodes alive, choosing Ente, storage design |
| `docs/` | Project site (GitHub Pages) |

## Hard-won lessons (details in PROGRESS.md)

- **Transsion (itel/Tecno/Infinix):**
  - The "Hiber" service freezes Termux. Fix: Battery Lab → Power Saving Management For Apps → **off**.
  - The power manager also force-removes wake locks after ~10 s.
- **realme/OPPO (ColorOS):** the *athena* cleaner kills Termux ~30 s after screen-off, even as a foreground service. Fix: **lock Termux (and Tailscale) in Recents**.
- **Android SELinux forbids linking `O_TMPFILE` files.** versitygw needs `--disableotmp`, or every upload fails with 403.

## License

[MIT](LICENSE) for this project's scripts and docs. Ente, versitygw, Tailscale, Termux and the other tools used keep their own licenses.

Project site: https://jahin-tazwar.github.io/drawercloud/
