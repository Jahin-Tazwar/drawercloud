# drawercloud

Turn the old Android phones in your drawer into a private, end-to-end encrypted photo cloud.

- **Storage nodes:** old Android phones running Termux. Stock Android is supported, so no root and no custom ROM is required.
- **Photos app:** [Ente](https://ente.io), self-hosted. Its server (museum) and Postgres run on the phone, with an S3 gateway ([versitygw](https://github.com/versity/versitygw)) storing the encrypted files.
- **Access:** private networking over [Tailscale](https://tailscale.com). Nothing is exposed to the public internet.
- **Cost:** zero. Free tiers only, no PC needed at runtime.

**Status:** early development. The single-node MVP runs on an itel A50 (Android 14 Go). Setup scripts and documentation will be published here once they have been cleaned up and tested.

Project site: https://jahin-tazwar.github.io/drawercloud/
