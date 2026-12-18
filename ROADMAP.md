# Roadmap

What comes next, in order. The current state and the exact next task are in [PROGRESS.md](PROGRESS.md); settled choices are in [DECISIONS.md](DECISIONS.md). Nothing here is started until the item before it is done.

## Now

1. **Owner walkthrough of the running system** (December 2026). The owner reads every script and config before more building. The pool is paused until it's finished.
2. **realme reliability.** Termux was killed twice while plugged in (2026-12-11 and 2026-12-15; see PROGRESS.md). Find the killer (ADB kill log, RUNBOOK step 4) and fix it before the realme stores photo data.
3. **Lock down Ente sign-up** once user 2's library upload has finished: remove the fixed sign-up codes, set `disable-registration`, set the admin.

## Next

4. **Storage pool:** the itel and realme act as one S3 store behind museum ([design](design/2026-12-07-storage-pool-design.md), [build plan](design/2026-12-08-storage-pool-plan.md), decisions D12 to D17).
5. **An off-site copy of the photo files themselves.** Today only the database and config leave the itel. When this and the pool are both done, D5 is satisfied and Google Photos can stop being the second copy.
6. **Cloudflare coordinator**, moved after the pool by D14.

## After the pool: "Keep available offline" in Ente Photos (Android)

**Status: idea, recorded 2026-12-18. Not started.** It's a change to the Ente Photos Android app (a personal fork at first). It doesn't touch the Ente server, the storage pool or the photo library.

### Goal

> My photos live in Ente. I choose which ones stay available offline on my phone. Those offline copies live inside Ente and never appear in the phone's normal gallery.

This is a product feature in its own right: a local, private, offline library that is always a copy of the cloud library. It is not just a way to hide photos.

### Workflow

For any photo or video:

1. **Upload** to Ente, and **verify** the server holds the complete original.
2. Choose **Keep available offline**.
3. Ente stores a **persistent copy in its own app-private storage**: not in shared storage, never indexed by MediaStore.
4. **Verify** the offline copy.
5. **Optionally remove the public copy** (for example from `DCIM/Camera`). Offline access stays.

Removing a public copy must never delete the cloud copy or the offline copy.

### Requirements

- The item can be viewed inside Ente with no network at all (airplane mode, or away from the tailnet).
- The offline copy survives app restarts, Android cache clean-up and Ente's own cache eviction.
- Xiaomi Gallery and other gallery apps can't see it.
- Photos and videos are both supported. Live photos count as both.
- **Existing Hide behaviour is unchanged.** "Offline" and "Hidden" are independent: an item can be either, both, or neither.
- Each item clearly shows three separate facts: **in the cloud**, **available offline**, **in device storage**.
- **Remove offline copy** frees Ente's private storage and keeps the cloud copy.
- **Restore / export to gallery** puts a copy back in shared storage, with original quality and metadata.
- Safe failure: interrupted downloads, crashes, a full phone, a failed file operation, and a removal of the public copy that's interrupted halfway. None of these can lose data or leave an item marked offline when it isn't.

### Temporary cache vs persistent offline storage

| | Ente's cache today | Proposed offline storage |
|---|---|---|
| Purpose | Speed up repeat views | A guaranteed local copy you chose |
| Who decides what's kept | Eviction rules | You, per item (later per album) |
| Lifetime | Videos: at most 50 items, 3 days. Images: the `flutter_cache_manager` defaults. The app's cache folder, which Android may clear at any time | Until you remove it |
| Location | App cache directory | App files directory (not cleared with the cache) |
| Content at rest | **Decrypted** file. Images with an unknown extension (e.g. HEIC) are converted to JPG | To be decided; aim: encrypted, original bytes |

These figures come from the Ente source on 2026-12-18: `lib/core/cache/video_cache_manager.dart` and `getFileFromServer` in `lib/module/download/file.dart`. Check them again before starting.

### Questions to investigate before designing

- **Encryption at rest.** Store the **encrypted** object exactly as the server holds it, and decrypt it into memory or a temporary file only when viewing. Or rely on Android's file-based encryption and the app sandbox alone. What does each mean for video streaming and seeking?
- **Original bytes.** The offline copy must be the original file, not the HEIC-to-JPG preview conversion used by the cache.
- **Uninstall, Clear data, or a lost local database.** Android deletes app-private storage on uninstall and on "Clear data". That's acceptable **only because the cloud copy is the source of truth**: offline copies are re-downloadable, never the only copy. Which items were kept offline should be recoverable (for example, stored as a per-file flag in Ente's synced metadata), so the offline set can be rebuilt automatically. `android:hasFragileUserData` (Android 10+) can offer to keep data on uninstall; it's worth a look but must not be relied on.
- **Verifying the cloud copy.** What exactly lets the app treat "uploaded" as "safe to remove the public copy"? A completed upload with a matching hash, at minimum.
- **Removing the public copy.** Ente already has "Delete on-device files" (`cleanup_hidden_from_device_page.dart`), and it holds `MANAGE_MEDIA`. Reuse that path, but only after the offline copy is verified.
- **Storage limits.** Show the space used, refuse when space is low, and let downloads resume.
- **Xiaomi/MIUI.** Check Xiaomi Gallery's "Recently deleted" and Xiaomi Cloud sync when another app removes a file.

### Existing upstream discussion

[ente/ente#12877](https://github.com/ente/ente/discussions/12877), "[Photos] Add an option to keep files in local cache indefinitely" (2026-09-14, no maintainer reply when checked on 2026-12-18), asks for a per-item **"keep in cache forever"** switch. It would keep large files from being evicted, keep them out of the public gallery, and avoid the unencrypted public Download. Another commenter asks for the same per album.

**This proposal extends it:**
- an explicit, verified **offline state**, separate from the cache;
- **removing the public device copy** safely once the offline copy is verified;
- **three-state status** per item;
- a **defined failure and recovery behaviour**;
- **encryption at rest** as a design goal.

Ente already does something similar in another app: Ente Locker added "Keep items locally for offline use" (release `locker-v1.0.3`).

### Path

1. Re-read the Ente code at the then-current version and write a design document here.
2. Comment on #12877 with the design, and ask the maintainers whether they'd accept it.
3. Build it in a personal fork, with its own application ID so it installs alongside the official app. Use it for several months.
4. If it proves reliable: an upstream PR, or publish the fork with Drawer Cloud. Ente is AGPL-3.0, so the fork's source must be published with it.
5. Only then switch off Google Photos backup on the owner's phone, which also needs items 4 and 5 above.
