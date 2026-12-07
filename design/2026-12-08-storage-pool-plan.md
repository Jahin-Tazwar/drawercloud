# Storage Pool Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> **This project overrides that default.** It's a learning project with a fixed split of work (memory: pool-learning-split). Tasks marked **Owner** are written by the owner. Claude first explains the idea, relating it to C/C++/Node, then reviews the owner's code. Claude does not write them unless the owner has failed twice or asks. Tasks marked **Claude** are written by Claude in the session, with explanations. No subagent writes Owner code.

**Goal:** Make the itel and the realme act as one S3 store behind Ente. This is a `pool` backend inside a versitygw v1.11.0 fork, with Ente unchanged.

**Architecture:**
- A Go module, `pool/`, lives in this repo. It holds:
  - the pure logic (placement, index, health), which is unit-tested on Windows;
  - `poolbe`, a `backend.Backend` that routes each object to a node. Each node is itself a `backend.Backend`: versitygw's posix backend for the itel, and its s3proxy backend for the realme.
- A small patch registers a `pool` subcommand in a versitygw v1.11.0 checkout on the itel, where the binary is built natively.
- The realme runs stock versitygw plus a tiny node agent.

**Tech Stack:**
- Go (module `go 1.26`) and versitygw v1.11.0 (`backend`, `backend/posix`, `backend/s3proxy`, `s3err`, `s3response`).
- `modernc.org/sqlite`, a pure-Go driver with no cgo.
- `gopkg.in/yaml.v3` and aws-sdk-go-v2 (already a versitygw dependency).
- Termux bash scripts.

**Spec:** [design/2026-12-07-storage-pool-design.md](2026-12-07-storage-pool-design.md). Read both documents. Section references (§) point to the spec.

**Location:** this plan lives in `design/` next to the spec, because `docs/` is the GitHub Pages site (Claude's call).

## Global Constraints

- versitygw **v1.11.0** exactly. The fork is a patch on that tag, never a long-lived edited checkout.
- The build has no cgo (`CGO_ENABLED=0`), so it builds for `GOOS=android GOARCH=arm64` natively in Termux.
- Ente is unchanged: the same endpoint `:3200`, bucket `b2-eu-cen`, root credentials and pre-signed URLs.
- Every listener binds only to the Tailscale IP plus `127.0.0.1`, never the home LAN. No public port forwarding.
- Upload durability:
  - local writes use posix `Fsync: true`;
  - the realme's versitygw runs `posix --fsync --disableotmp`;
  - no success is returned before the node has acknowledged the write.
- Secrets live only in `~/.config/personal-cloud/` on the phones, never in the repo, config examples, logs or alerts.
- Committed docs and examples use placeholders such as `<itel-tailnet-ip>` and `<realme-tailnet-ip>`. Scan the staged diff before every push.
- Fixed values:
  - small object `< 1 MiB` (1 048 576 B);
  - multipart or unknown-size minimum usable space `1 GiB`;
  - reserves: itel `5 GiB`, realme `2 GiB`;
  - probes every `30 s`;
  - `suspect` after 1–2 consecutive failures;
  - `offline` after `≥ 3` failures or `2 min` without a success;
  - "node offline" alert after `15 min`.
- Ports:
  - pool gateway `:3200`;
  - realme store `:3200`;
  - node agent `:3290`;
  - test gateway `:3300`;
  - test museum `:8081`.
- Errors:
  - no space or rollback cap: `InsufficientStorage` (HTTP 507), from `s3err.ErrNoSpaceLeftOnDevice`;
  - node offline: `ServiceUnavailable` (HTTP 503), as an `s3err.APIError` literal.
- Destructive steps need the owner's explicit approval first. These include stopping production, deleting data, `git checkout -B` over a dirty tree, and dropping databases.
- versitygw's Apache-2.0 `LICENSE` and `NOTICE` stay in the fork. Files in `pool/fork/` carry an Apache-2.0 header naming their origin.

## Review Focus

These are the failure modes most likely to hit real use that the spec doesn't spell out. Each one has a pinned test in the task that owns the code.

1. **A retried upload of the same key.** Ente retries after a timeout, even when the first attempt landed. If the key is already indexed on an online node, the new write goes to *that* node. If that node is offline, the new write goes elsewhere and the old copy gets a pending delete. Either way exactly one copy is indexed. (Task 9)
2. **A delete, then a re-upload, then the node returns.** A pending delete for a key on node N must never remove a newer copy of that key on N. Placing a key on N clears any pending delete for that key on N. Applying pending deletes skips any key the index now has on N. (Task 10)
3. **A pre-signed PUT with no `Content-Length`.** Treat the size as unknown and apply the 1 GiB rule. Never panic on a nil `ContentLength`. (Task 9)
4. **A burst of large uploads between two 30 s probes.** Placement must subtract the bytes the pool has written to each node since that node's last probe. Otherwise the realme could be filled past its reserve. (Task 9)
5. **Object-level calls silently answered by the itel's posix store.** Embedding the gateway backend passes every unrouted method through. A realme object must never get "NoSuchKey" or wrong data from a method nobody routed, such as `DeleteObjects`, `GetObjectAttributes`, `GetObjectTagging` or `ListObjects` (v1). (Task 11)

---

## File structure

```
pool/                                  Go module github.com/Jahin-Tazwar/drawercloud/pool
  go.mod, go.sum
  config/config.go(+_test)             pool.yaml → Config                         Claude
  placement/placement.go(+_test)       choose a node for a write                  Owner
  index/index.go(+_test)               SQLite: objects, uploads, pending deletes   Owner
  health/tracker.go(+_test)            online/suspect/offline state machine       Owner
  health/prober.go(+_test)             30 s probe loop, free-space cache          Claude
  diskfree/diskfree_unix.go, _other.go statfs wrapper (unix) / error stub         Claude
  poolbe/pool.go(+_test)               Pool type, New, pass-through, Put/Get/Head Claude
  poolbe/fakenode_test.go              in-memory backend.Backend for tests        Claude
  poolbe/delete.go(+_test)             DeleteObject(s), pending deletes          Owner
  poolbe/multipart.go, copy.go, list.go(+_test)  routing                         Claude
  poolbe/refuse.go(+_test)             object methods that must not pass through  Claude
  poolbe/adopt.go(+_test)              adoption scan, `writing` reconciliation, rebuild-index  Owner
  poolbe/drain.go(+_test)              drain <node>                               Owner
  cmd/nodeagent/main.go(+_test)        realme agent: GET /status on :3290         Claude
  cmd/s3check/main.go                  integration conformance checker            Claude
  fork/gwcli_pool.go                   → versitygw cmd/internal/gwcli/pool.go     Claude
  fork/main.go.patch                   registers gwcli.PoolCommand()              Claude
  build-gw.sh                          build the fork on the itel                 Claude
  pool.example.yaml                    placeholder config                         Claude
  test/run-test-gw.sh, test/run-test-museum.sh                                    Claude
node/phase1/run-node.sh, setup-realme-store.sh   realme store + agent             Claude
node/phase1/build-museum.sh, setup-postgres.sh   DB pool cap (Task 1)             Claude
learn/                                 warm-up exercises (git-ignored)            Owner
```

---

### Task 0: Setup, record the decisions, commit the spec (Claude, with the owner)

**Files:**
- Modify: `DECISIONS.md` and `.gitignore` (add `learn/`).
- Modify: the spec's status line, to "approved 2026-12-08".

- [ ] **Step 1:** The owner installs Go on the PC with `winget install GoLang.Go`, then opens a new terminal. Check: `go version` prints go1.26 or newer.
- [ ] **Step 2:** Add DECISIONS D12–D17:
  - D12: pool approach A, which confirms P1.
  - D13: placement option 2, with the reserves.
  - D14: the coordinator comes after the pool (a scope change).
  - D15: the learning split.
  - D16: the 4-week rollback cap.
  - D17: quotas, 10 GB for user 1 and 20 GB for user 2 (this settles D9).
- [ ] **Step 3:** Scan the diff for IPs, emails and IDs: `git diff | grep -nE '100\.[0-9]+\.|@|tskey'`. Expected: no hits except Markdown text.
- [ ] **Step 4:** Commit with `git add DECISIONS.md .gitignore design/ && git commit -m "Storage pool: approved design, build plan, decisions D12-D17"`.

### Task 1: Prerequisite: cap museum's database pool (Claude writes, the owner picks a quiet time)

Two museums (production plus the Task 16 test museum) must fit in Postgres's connection slots.

**Files:**
- Modify: `node/phase1/build-museum.sh`, by adding a second `sed` patch next to the metrics patch.
- Modify: `node/phase1/setup-postgres.sh:29`, changing `max_connections = 20` to `30`. That gives 27 non-superuser slots, enough for 2 × 9 plus tools. Each idle backend costs a few MB.

- [ ] **Step 1:** Patch `cmd/museum/main.go`:
  - the main pool (lines ~1330–1331): `SetMaxIdleConns(50)` becomes `2`, and `SetMaxOpenConns(80)` becomes `6`;
  - the latency-sensitive pool (~1355–1356): `SetMaxIdleConns(50)` becomes `1`, and `SetMaxOpenConns(100)` becomes `3`.

  Anchor each `sed` on the surrounding function, and finish with a `grep -c` guard that exits non-zero if the patch didn't land. The patch works the same way as the existing metrics patch.
- [ ] **Step 2:** Deploy and rebuild on the itel with `~/bin/build-museum.sh`. Expected: `build ok`.
- [ ] **Step 3:** The owner approves a restart at a time when nothing is uploading. Then set `max_connections = 30` in the live `postgresql.conf`, restart Postgres, and run `~/bin/restart-ente.sh`.
- [ ] **Step 4:** Verify under load. Upload ~50 photos from the desktop app, then run:

  ```
  psql -d ente_db -tAc "select count(*) from pg_stat_activity where usename='pguser'"
  ```

  Expected: `≤ 9`. Also `psql -h 127.0.0.1 -U pguser -d ente_db -c 'select 1'` connects with no "slots reserved" error, and museum answers `/ping`.
- [ ] **Step 5:** Close the PROGRESS.md open issue, and commit with `"Cap museum's DB pool; max_connections 30"`.

### Task 2: Go warm-up (Owner)

Not committed: `learn/` is git-ignored. Claude explains each concept before the exercise, then reviews the code.

- [ ] **Step 1:** Do *A Tour of Go* (go.dev/tour): Basics, Methods and interfaces, Generics (skim), Concurrency. Check: you can explain an interface value, `error` as a value, `defer`, and a goroutine plus a channel.
- [ ] **Step 2:** Exercise 1, in `learn/objfiles`:

  ```go
  func Put(root, bucket, key string, r io.Reader) (etag string, err error)
  func Get(root, bucket, key string) (io.ReadCloser, error)
  ```

  - The layout is `<root>/<bucket>/<key>`; the folders in the key become directories.
  - Writes go to a temp file in the same folder, then fsync, then rename. This is the same idea as versitygw `--disableotmp`.
  - The etag is the hex MD5.
  - Tests:
    - `TestRoundTrip`: the bytes and the MD5 etag match.
    - `TestKeyWithSlashesMakesDirs`: `"1/ab/c"` creates `root/b/1/ab/c`.
    - `TestGetMissing`: `errors.Is(err, fs.ErrNotExist)`.
    - `TestNoTempLeftBehind`: after a `Put`, the folder holds exactly one file.
  - Run `go test ./...` and expect PASS.
- [ ] **Step 3:** Exercise 2, in `learn/toypool`. Write two folders as "nodes" with `Choose(free map[string]int64, size int64, rnd *rand.Rand) string`, weighted by free space. Tests are table-driven:
  - with 10 000 trials at `rand.New(rand.NewPCG(1, 2))` and free `{a: 300, b: 100}`, `b` gets between 0.22 and 0.28 of the picks;
  - a node with `free < size` is never picked.

  Run `go test ./...` and expect PASS.

### Task 3: Module skeleton, config and disk-free helper (Claude)

**Files:**
- Create:
  - `pool/go.mod`;
  - `pool/config/config.go` and its test;
  - `pool/diskfree/diskfree_unix.go` (`//go:build unix`);
  - `pool/diskfree/diskfree_other.go` (`//go:build !unix`, which returns an error);
  - `pool/pool.example.yaml`.

**Interfaces (Produces):**

```go
package config
type Node struct {
    Name, Kind        string // Kind: "local" | "s3"
    Gateway           bool   // exactly one; must be Kind "local"
    Root              string // local: store directory
    Endpoint          string // s3: http://<tailnet-ip>:3200
    CredentialsFile   string // s3: file with S3_KEY=/S3_SECRET= lines
    AgentURL          string // s3: http://<tailnet-ip>:3290/status
    AgentSecretFile   string
    ReserveBytes      int64  // parsed from "5GiB"
}
type Config struct { Index string; RollbackCap bool; Nodes []Node }
func Load(path string) (*Config, error)
func ParseSize(s string) (int64, error) // "5GiB", "512MiB", "1048576"

package diskfree
func Free(path string) (free, total int64, err error)
```

- [ ] **Step 1:** Write the tests:
  - `TestParseSize`: `"5GiB"` is `5<<30`; `"512MiB"` is `512<<20`; `"7"` is `7`; `"5GB"` is an error. Only binary units are allowed, to avoid confusion.
  - `TestLoadExample`: loads `pool.example.yaml` and gets 2 nodes, the gateway is `itel`, and `RollbackCap` is true.
  - `TestLoadRejects`: rejects duplicate names, no gateway, two gateways, an `s3` gateway, and an unknown kind.
- [ ] **Step 2:** Run `cd pool && go test ./config/`. Expected: FAIL (undefined: `Load`).
- [ ] **Step 3:** Implement `Load` with `yaml.v3` and strict known fields, plus the validation. YAML keys are snake_case, and the cap key is `rollback_cap` (spec §5.6). The example uses placeholders only.
- [ ] **Step 4:** Run `go test ./... && go vet ./...` on Windows. Expected: PASS.
  - Also check that `go build github.com/versity/versitygw/backend github.com/versity/versitygw/backend/s3proxy` succeeds on Windows.
  - If versitygw doesn't compile on Windows, the `poolbe` tests run in WSL. Record that in the plan and the RUNBOOK.
- [ ] **Step 5:** Commit with `"pool: module skeleton, config, diskfree"`.

### Task 4: Placement (Owner)

**Files:** Create `pool/placement/placement.go` and `placement_test.go`.

**Interfaces (Produces):**

```go
package placement
const SmallObject = 1 << 20     // < this → gateway preferred
const UnknownSizeMin = 1 << 30  // multipart or unknown size needs this much usable
var ErrNoSpace = errors.New("no node has room")
var ErrRollbackCap = errors.New("rollback cap reached")
type NodeView struct { Name string; Gateway, Placeable bool; Free, Reserve int64 }
type Request struct {
    Size           int64 // -1 = unknown (multipart, or no Content-Length)
    StoredOffGateway int64 // bytes the index holds on non-gateway nodes
    RollbackCap    bool
}
type Decision struct { Node string; GatewayAtReserve bool }
func Choose(req Request, nodes []NodeView, rnd *rand.Rand) (Decision, error)
```

Rules (§5.3), with `usable = Free − Reserve`:
1. If `0 ≤ Size < SmallObject` and the gateway is placeable with `usable ≥ Size`, choose the gateway. Otherwise set `GatewayAtReserve = true` and fall through.
2. Choose randomly, weighted by `usable`, among placeable nodes with `usable ≥ need`. Here `need` is `Size`, or `UnknownSizeMin` when `Size < 0`.
3. None qualifies: return `ErrNoSpace`.
4. If `RollbackCap` is set and `StoredOffGateway + max(Size,0) > usable(gateway)`, return `ErrRollbackCap`. This is checked first.

- [ ] **Step 1:** Write the table-driven `TestChoose`. Use `itel{Gateway, Placeable, Free: 32<<30, Reserve: 5<<30}` and `realme{Placeable, Free: 16<<30, Reserve: 2<<30}` unless a row says otherwise. Cases:
  - `small_on_gateway`: size `500<<10` gives `itel`, and `GatewayAtReserve == false`.
  - `small_falls_through_at_reserve`: itel `Free = 5<<30 + 100`, size `500<<10` gives `realme` with `GatewayAtReserve == true`.
  - `offline_never_chosen`: realme `Placeable = false`, size `3<<20`, gives `itel` on all 1000 trials.
  - `too_small_never_chosen`: realme `Free = 2<<30 + 1<<20`, size `3<<20`, gives `itel` on all trials.
  - `unknown_size_needs_1GiB`: size `-1`, realme `Free = 2<<30 + 512<<20`, gives `itel` on all trials.
  - `no_space`: both at their reserve, size `3<<20`, gives `ErrNoSpace`.
  - `cap_blocks`: `RollbackCap`, `StoredOffGateway = 27<<30`, size `3<<20`, gives `ErrRollbackCap`.
  - `cap_off_allows`: the same as above with `RollbackCap = false` gives no error.
  - `negative_usable_no_panic`: itel `Free < Reserve`, size `3<<20`, gives `realme`.
- [ ] **Step 2:** Write `TestWeightedShare`. Use 10 000 trials with `rand.New(rand.NewPCG(1, 2))` and size `3<<20`. The realme share must be in `[0.30, 0.38]`; the expected value is 14/41 ≈ 0.341.
- [ ] **Step 3:** Run `go test ./placement/`. Expected: FAIL.
- [ ] **Step 4:** Implement `Choose`.
- [ ] **Step 5:** Run `go test ./placement/`. Expected: PASS. Then Claude reviews.
- [ ] **Step 6:** Commit with `"pool: placement"`.

### Task 5: Index (Owner; Claude does the driver spike)

**Files:** Create `pool/index/index.go` and `index_test.go`.

**Interfaces (Produces):**

```go
package index
type Object struct { Bucket, Key, Node, ETag, State string; Size int64; Created time.Time } // State: "present" | "writing"
func Open(path string) (*Index, error)   // WAL, synchronous=FULL, busy_timeout=5000, creates schema (§5.2)
func (*Index) Close() error
func (*Index) PutWriting(ctx context.Context, bucket, key, node string, size int64) error  // upsert; also clears pending_deletes(bucket,key,node)
func (*Index) MarkPresent(ctx context.Context, bucket, key, etag string, size int64) error
func (*Index) Lookup(ctx context.Context, bucket, key string) (Object, bool, error)
func (*Index) Remove(ctx context.Context, bucket, key string) error
func (*Index) List(ctx context.Context, bucket, prefix, startAfter string, max int) ([]Object, error) // present only, key order
func (*Index) StoredBytes(ctx context.Context, node string) (int64, error)                // present + writing
func (*Index) Writing(ctx context.Context) ([]Object, error)
func (*Index) AddPendingDelete(ctx context.Context, bucket, key, node string) error
func (*Index) PendingDeletes(ctx context.Context, node string) ([]Object, error)
func (*Index) ClearPendingDelete(ctx context.Context, bucket, key, node string) error
func (*Index) PutUpload(ctx context.Context, uploadID, bucket, key, node string) error
func (*Index) Upload(ctx context.Context, uploadID string) (node string, ok bool, err error)
func (*Index) RemoveUpload(ctx context.Context, uploadID string) error
func (*Index) Backup(ctx context.Context, dest string) error   // VACUUM INTO
type NodeRow struct { Name, State string; LastSeen time.Time }
func (*Index) SetNode(ctx context.Context, name, state string, lastSeen time.Time) error // the prober writes on every probe
func (*Index) Nodes(ctx context.Context) ([]NodeRow, error)                            // `pool status` reads this while the gateway runs
```

- [ ] **Step 1 (Claude):** Do a driver spike on the itel. Build a 20-line program that opens `modernc.org/sqlite`, sets WAL and inserts a row, using `CGO_ENABLED=0 go build` in Termux, then run it.
  - Expected output: `wal 1`.
  - If it fails, switch to `github.com/ncruces/go-sqlite3`, and record the switch here and in DECISIONS.
- [ ] **Step 2:** Write the tests, each with `t.TempDir()`:
  - `TestOpenSetsWAL`: `PRAGMA journal_mode` is `wal`, and `PRAGMA synchronous` is `2`.
  - `TestWritingThenPresent`: `Lookup` gives `State == "writing"`, then `"present"`, with the new ETag and size.
  - `TestLookupMissing`: `ok == false`, `err == nil`.
  - `TestListPrefixAndPaging`: with keys `1/a`, `1/b`, `2/a` present and `1/c` writing:
    - `List("b","1/","",1)` gives `[1/a]`;
    - `List("b","1/","1/a",10)` gives `[1/b]`, so writing rows are hidden.
  - `TestStoredBytes`: rows of 10 and 20 bytes on `realme` and 5 bytes on `itel` give realme `30`.
  - `TestPutClearsPendingDelete`: after `AddPendingDelete(b,k,realme)` and then `PutWriting(b,k,realme,..)`, `PendingDeletes(realme)` is empty. This pins Review Focus 2.
  - `TestUploadsRoundTrip`: an upload is stored, then removed.
  - `TestReopenKeepsData`: data survives a close and reopen.
  - `TestBackup`: the backup file opens and holds the same rows.
  - `TestNodesRoundTrip`: `SetNode` twice for the same name gives one row with the latest state.
  - `TestTwoHandles`: a second `Open` of the same file can read while the first writes. This proves `pool status` works alongside the gateway.
- [ ] **Step 3:** Run `go test ./index/`. Expected: FAIL.
- [ ] **Step 4:** Implement the index, using `database/sql` with `?` parameters only and never string-built SQL.
- [ ] **Step 5:** Run `go test ./index/` (expected: PASS), then Claude reviews. Commit with `"pool: SQLite index"`.

### Task 6: Health tracker (Owner) and prober (Claude)

**Files:**
- Create `pool/health/tracker.go` and its test (Owner).
- Create `pool/health/prober.go` and its test (Claude).

**Interfaces (Produces):**

```go
package health
type State int // Online, Suspect, Offline
func NewTracker(now func() time.Time) *Tracker
func (*Tracker) Success(node string) (cameBack bool) // cameBack: was Offline, now Online
func (*Tracker) Failure(node string)
func (*Tracker) State(node string) State   // unknown node → Offline until its first success
func (*Tracker) Placeable(node string) bool // State == Online
func (*Tracker) OfflineSince(node string) (time.Time, bool)

type ProbeFunc func(ctx context.Context) (free int64, err error)
type Prober struct{ /* Tracker, per-node ProbeFunc, Interval 30s, OnCameBack func(node) */ }
func (*Prober) Run(ctx context.Context)      // probes immediately, then every Interval
func (*Prober) Free(node string) (free int64, at time.Time, ok bool)
func (*Prober) NoteWritten(node string, n int64) // bytes written since last probe (Review Focus 4)
func (*Prober) EffectiveFree(node string) int64  // last probe free − bytes written since
```

- [ ] **Step 1 (Owner):** Write the tracker tests with a fake clock:
  - `TestStartsOffline`.
  - `TestOneFailureSuspect`: success, failure gives `Suspect`, and `Placeable` is false.
  - `TestThreeFailuresOffline`.
  - `TestTwoMinutesSilentOffline`: a success at t0 gives `Online` at t0+119 s and `Offline` at t0+121 s.
  - `TestComeBack`: an `Offline` node then a `Success` gives `cameBack == true`; a second `Success` gives `false`.
  - `TestSuccessResetsFailures`.
- [ ] **Step 2 (Owner):** Run the tests (expect FAIL), implement with a `sync.Mutex`, then run them again (expect PASS). Claude reviews.
- [ ] **Step 3 (Claude):** Write the prober tests with fake `ProbeFunc`s and a 10 ms interval:
  - `TestProberMarksOnline`;
  - `TestProberCallsOnCameBack` exactly once;
  - `TestEffectiveFreeSubtractsWrites`: a probe reads 10 GiB, then `NoteWritten(3 GiB)` gives 7 GiB, and the next probe resets it.
- [ ] **Step 4 (Claude):** Implement the prober, run `go test -race ./health/` (expected: PASS), and commit with `"pool: health tracker and prober"`.

### Task 7: Node agent (Claude)

**Files:** Create `pool/cmd/nodeagent/main.go` and `main_test.go`.

**Interfaces (Produces):**
- `GET /status` requires the `X-Drawercloud-Secret` header, compared with `subtle.ConstantTimeCompare`. Without it the response is `401` with an empty body.
- The response is `{"free_bytes":int,"total_bytes":int,"uptime_s":int,"battery_temp_c":float|null,"charging":bool|null}`. Battery fields come from the last line of `~/heartbeat.csv` (columns `time,pct,temp,plugged,net,wl`).
- Flags:
  - `--listen` (repeatable);
  - `--store`;
  - `--secret-file`;
  - `--heartbeat`.
- The agent refuses to start if any `--listen` address is not `127.0.0.1:*` or a `100.x` address.

- [ ] **Step 1:** Write the tests with `httptest`, plus a fake `diskfree` and heartbeat file:
  - `TestNoSecret401`;
  - `TestWrongSecret401`;
  - `TestStatusJSON`, where all fields are present and `charging` is true for `"PLUGGED_AC"`;
  - `TestMissingHeartbeatGivesNulls`;
  - `TestRefusesLANListen`: `0.0.0.0:3290` is an error.
- [ ] **Step 2:** Run the tests (expect FAIL), implement the agent, then run `go test ./cmd/nodeagent/` (expect PASS). Commit with `"pool: node agent"`.

### Task 8: realme store and agent on the phone (Claude; the owner approves the install)

**Files:**
- Create `node/phase1/setup-realme-store.sh`, run once. It:
  - creates `~/cloud/s3`;
  - writes `~/.config/personal-cloud/s3.env` with 32-byte random keys from `openssl rand -hex`, mode 600;
  - writes `agent.secret`, mode 600;
  - prints nothing secret.
- Create `node/phase1/run-node.sh`. It is modelled on `run-ente.sh`: a flock, wait for the Tailscale IP, and `supervise` loops for two services:
  - `versitygw --port 127.0.0.1:3200 --port $TS_IP:3200 posix --fsync --disableotmp ~/cloud/s3`;
  - `nodeagent --listen 127.0.0.1:3290 --listen $TS_IP:3290 …`.
- Modify `node/phase0/start-node.sh` to add a line starting `run-node.sh` when it's installed, the same way as `run-ente.sh`.

- [ ] **Step 1:** Build the binaries on the itel with `CGO_ENABLED=0` (stock versitygw v1.11.0 and nodeagent), copy them to the realme over the tailnet with `scp`, and check `versitygw --version` on the realme. Expected: `v1.11.0`.
- [ ] **Step 2:** Run the setup, start `run-node.sh`, and create the buckets `b2-eu-cen` and `pool-test` on the realme with signed `curl -X PUT`.
- [ ] **Step 3:** Copy the credentials to the itel as `~/.config/personal-cloud/node-realme.env` and `node-realme-agent.secret`, mode 600, using `scp` between the phones. Never route them through the PC's repo.
- [ ] **Step 4:** Verify from the itel:
  - `curl -s -H "X-Drawercloud-Secret: $(cat …)" http://<realme-tailnet-ip>:3290/status` gives JSON with `free_bytes` > 10 GiB;
  - without the header the response is `401`;
  - from the PC on home Wi-Fi, `curl http://<realme-lan-ip>:3200/` gets connection refused.
- [ ] **Step 5:** Reboot the realme. Both services come back within 5 min. Commit with `"realme: storage node (versitygw + node agent)"`.

### Task 9: Pool backend: core type, Put, Get and Head (Claude)

**Files:**
- Create `pool/poolbe/pool.go`, `pool/poolbe/fakenode_test.go` and `pool/poolbe/pool_test.go`.

**Interfaces:**
- Consumes `placement.Choose`, every `index.*` method, and the `health.Tracker` and `Prober` methods above.
- Produces:

```go
package poolbe
type Node struct { Name string; Gateway bool; Reserve int64; Backend backend.Backend }
type Deps struct {
    Nodes []Node; Index *index.Index; Health *health.Tracker; Prober *health.Prober
    Rand *rand.Rand; RollbackCap bool; Alert func(key, msg string)
}
type Pool struct { backend.Backend /* = gateway node, for pass-through */ ; /* … */ }
func New(d Deps) (*Pool, error)
func (p *Pool) node(name string) (Node, bool)
func (p *Pool) place(ctx context.Context, bucket, key string, size int64) (Node, error) // sticky + Choose
var ErrNodeOffline = s3err.APIError{Code: "ServiceUnavailable", Description: "The storage node holding this object is offline.", HTTPStatusCode: 503}
```

- `fakeNode` is an in-memory `backend.Backend`. It embeds `backend.BackendUnsupported` and implements Put, Get, Head, Delete, Copy, the multipart calls and `ListObjectsV2`. It has a `fail bool` switch.
- `place`:
  - **sticky:** if the key is indexed on an online node, that node gets the write;
  - otherwise `placement.Choose`, using `Prober.EffectiveFree` and `StoredBytes` for the cap;
  - if the result is `GatewayAtReserve`, it alerts.

- [ ] **Step 1:** Write the tests, each with two fake nodes (`itel` as the gateway, `realme`):
  - `TestPutIndexesAndStores`: the object is on its chosen node, the row is `present`, and the ETag matches.
  - `TestPutSmallGoesToGateway`.
  - `TestPutNilContentLength`: `ContentLength == nil` doesn't panic and is placed with the 1 GiB rule (Review Focus 3).
  - `TestPutRetryOverwriteStaysOnSameNode`: the same key put twice gives one row, a node that doesn't change, and no copy on the other node (Review Focus 1).
  - `TestPutOverwriteWhenHolderOffline`: the realme holds K and goes offline, then K is put again. It lands on the itel, the index points to the itel, and there is a pending delete for (K, realme).
  - `TestPutSmallRetriesOnOtherNode`: the realme fails a 500 KiB object that was forced to the realme by the itel being at its reserve. The put succeeds on the itel, and the realme records a failure.
  - `TestPutLargeFailureNotRetried`: a 3 MiB body on the failing node returns an error, and no row remains.
  - `TestBurstRespectsReserve`: the realme's effective free is 2 GiB + 10 MiB, then 4 × 3 MiB puts. At most 3 land on the realme (Review Focus 4).
  - `TestPutNoSpace507`: `errors.As` gives an `s3err.APIError` with `HTTPStatusCode == 507`.
  - `TestGetHeadRouteByIndex`.
  - `TestGetFallsBackToGatewayStore`: an object is on the gateway fake but not in the index, and it's still served.
  - `TestGetOfflineNode503`.
  - `TestGetMissingNoSuchKey`.
- [ ] **Step 2:** Run `go test ./poolbe/`. Expected: FAIL.
- [ ] **Step 3:** Implement `pool.go`. Bodies under `SmallObject` are buffered with `io.ReadAll` so they can be replayed; larger bodies are streamed. `NoteWritten` is called after each successful write.
- [ ] **Step 4:** Run `go test -race ./poolbe/`. Expected: PASS. Commit with `"pool: backend core (put/get/head)"`.

### Task 10: Deletes and pending deletes (Owner)

**Files:** Create `pool/poolbe/delete.go` and `delete_test.go`.

**Interfaces (Produces):**

```go
func (p *Pool) DeleteObject(ctx context.Context, in *s3.DeleteObjectInput) (*s3.DeleteObjectOutput, error)
func (p *Pool) DeleteObjects(ctx context.Context, in *s3.DeleteObjectsInput) (s3response.DeleteResult, error) // loop over DeleteObject
func (p *Pool) ApplyPendingDeletes(ctx context.Context, node string) error // Prober.OnCameBack calls this
```

- [ ] **Step 1:** Write the tests:
  - `TestDeleteOnlineNode`: the object is gone from the node and the row is removed.
  - `TestDeleteOfflineNodeRecordsPending`: success is returned, the row is removed, and `PendingDeletes(realme)` holds the key.
  - `TestApplyPendingDeletes`: after the node comes back, the file is gone and the pending list is empty.
  - `TestApplySkipsReuploadedKey`: delete K while the realme is offline, then K is re-uploaded onto the realme, then apply runs. K still exists on the realme (Review Focus 2).
  - `TestDeleteMissingKeySucceeds`: S3 semantics.
  - `TestDeleteObjectsMixed`: two online objects and one offline-node object all report deleted.
- [ ] **Step 2:** Run the tests (expect FAIL), implement, then run them again (expect PASS). Claude reviews. Commit with `"pool: deletes and pending deletes"`.

### Task 11: Multipart, copy, listing, and refusing unrouted methods (Claude)

**Files:**
- Create `pool/poolbe/multipart.go`, `copy.go`, `list.go` and `refuse.go`, each with a test file.

- **Multipart:**
  - `CreateMultipartUpload` places with size `-1`, calls the chosen node, and stores the upload ID in `uploads`.
  - `UploadPart`, `ListParts` and `AbortMultipartUpload` route by `uploads`.
  - `CompleteMultipartUpload` routes, then `PutWriting` and `MarkPresent` with the final size from `HeadObject`, then `RemoveUpload`.
  - An unknown upload ID gives `NoSuchUpload`.
  - `ListMultipartUploads` merges across online nodes.
  - `UploadPartCopy` is supported only when the source is on the same node; otherwise it gives `ErrNotImplemented`.
- **Copy:** a same-node copy is native. A cross-node copy places at the destination, does a Get on the source, then a Put on the destination.
- **Listing:** `ListObjectsV2` and `ListObjects` (v1) come from `index.List`. They support `Prefix`, `Delimiter` (collapsing into `CommonPrefixes`), `MaxKeys` (default 1000), `StartAfter`, and `ContinuationToken`, which is the last key returned.
- **Refuse:** this is an explicit list of the object-level methods in `backend.Backend` that aren't routed above. Each routes by index if that's trivial: `GetObjectAttributes`, `GetObjectTagging`, `PutObjectTagging`, `DeleteObjectTagging`, `GetObjectAcl`, `PutObjectAcl`, `GetObjectRetention`, `PutObjectRetention`, `GetObjectLegalHold`, `PutObjectLegalHold`, `RestoreObject`, `SelectObjectContent`. Otherwise it returns `s3err.ErrNotImplemented`. Bucket-level methods stay on the embedded gateway.

- [ ] **Step 1:** Write the tests:
  - `TestMultipartRoutesToChosenNode`: a 3-part upload lands on the realme, the row is present, and the upload row is gone.
  - `TestMultipartUnknownUpload`.
  - `TestCopySameNode`, `TestCopyCrossNode`.
  - `TestListDelimiterAndPaging`: keys `1/a`, `1/b`, `2/x`.
    - Delimiter `/` gives the common prefixes `1/` and `2/`.
    - `MaxKeys 1` with no delimiter gives 3 pages that chain by `ContinuationToken`.
  - `TestListUnchangedWhenNodeOffline`.
  - `TestNoObjectMethodFallsThrough` (Review Focus 5). Use reflection over `backend.Backend`. For every method whose input has a `Key` field, call it on an object stored only on the realme fake. The result must not be the gateway's `NoSuchKey`; it must route or be `NotImplemented`.
- [ ] **Step 2:** Run the tests (expect FAIL), implement, then run `go test -race ./poolbe/` (expect PASS). Commit with `"pool: multipart, copy, listing, method audit"`.

### Task 12: Adoption, crash reconciliation and rebuild-index (Owner)

**Files:** Create `pool/poolbe/adopt.go` and `adopt_test.go`.

**Interfaces (Produces):**

```go
func (p *Pool) Adopt(ctx context.Context, node string) (added int, err error)     // walk node's buckets via ListBuckets + ListObjectsV2; insert missing as present; never moves/deletes
func (p *Pool) ReconcileWriting(ctx context.Context) error // per `writing` row: Head on node → exists: MarkPresent(etag,size); missing: Remove
func (p *Pool) RebuildIndex(ctx context.Context) (Report, error) // Adopt every online node into an empty index
type Report struct { Added int; Duplicates []string } // key on >1 node: keep the newer LastModified in index, list the other; delete nothing
```

- Startup order, which is wired in Task 14: `ReconcileWriting`, then `Adopt(gateway)` if the index has no rows for the gateway, then the prober starts.

- [ ] **Step 1:** Write the tests:
  - `TestAdoptGatewayAllPresent`: 5 objects in the gateway fake give `added == 5`, and the nodes are untouched.
  - `TestAdoptIsIdempotent`: a second run adds 0.
  - `TestReconcileWritingPresent`: the file exists, so the row becomes `present` with the node's ETag.
  - `TestReconcileWritingMissing`: the row is removed.
  - `TestRebuildMatchesOriginal`: put 20 objects across nodes, delete the index file, rebuild. `List` gives identical keys, nodes and sizes.
  - `TestRebuildReportsDuplicates`.
- [ ] **Step 2:** Run the tests (expect FAIL), implement, then run them again (expect PASS). Claude reviews. Commit with `"pool: adoption, reconciliation, rebuild-index"`.

### Task 13: Drain (Owner)

**Files:** Create `pool/poolbe/drain.go` and `drain_test.go`.

**Interfaces (Produces):**

```go
func (p *Pool) Drain(ctx context.Context, from, to string, dryRun bool) (DrainReport, error)
type DrainReport struct { Objects int; Bytes int64; Fits bool }
```

- **Refuse up front** (`Fits=false`, no copying) unless `StoredBytes(from) ≤ usable(to)`.
- **Per object:** Get on `from`, then Put on `to`. Next, Head on `to` and compare the ETag with the index's ETag. Then repoint the row. Only then delete on `from`.
- **Restartable:** an interrupted drain can be run again safely.
- **Runs offline:** drain runs while the gateway is stopped, taking an exclusive lock file next to `index.db` (Claude's call). That avoids racing new placements.

- [ ] **Step 1:** Write the tests:
  - `TestDrainRefusesWhenNoFit`: nothing is moved.
  - `TestDrainDryRun`: the counts are correct and nothing moves.
  - `TestDrainMovesAll`: every row's `Node == "itel"`, the realme fake is empty, and the bytes are identical.
  - `TestDrainInterruptedResumes`: the destination fails on the 3rd object. Running drain again completes with no duplicates and no loss.
  - `TestDrainETagMismatchKeepsSource`: a corrupted copy means the source isn't deleted, the row isn't repointed, and an error is returned.
- [ ] **Step 2:** Run the tests (expect FAIL), implement, then run them again (expect PASS). Claude reviews. Commit with `"pool: drain"`.

### Task 14: versitygw `pool` subcommand and build (Claude)

**Files:**
- Create:
  - `pool/fork/gwcli_pool.go`, which has an Apache-2.0 header and is copied to `cmd/internal/gwcli/pool.go`;
  - `pool/fork/main.go.patch`, which adds `gwcli.PoolCommand(),` after `posixCommand,`;
  - `pool/build-gw.sh`.

**Interfaces (Produces):**
- Run the gateway with `versitygw [global flags] pool --config FILE`. The startup steps are:
  1. load the config;
  2. open the index;
  3. build the gateway node with `posix.New(root, meta.XattrMeta{}, posix.PosixOpts{Fsync: true, ForceNoTmpFile: true, Concurrency: <posix default>, …defaults})`;
  4. build each `s3` node with `s3proxy.New(ctx, key, secret, endpoint, "us-east-1", "", false, false, false, false, true, false, false)`;
  5. run the tracker and prober, where probes use `diskfree.Free` locally and the agent `/status` remotely. On every probe the prober calls `index.SetNode`, and its `OnCameBack` is `pool.ApplyPendingDeletes`. `Deps.Alert(key, msg)` logs the alert and touches `~/cloud/pool/alerts/<key>`, which `node-health.sh` turns into ntfy alerts (Task 18). The pool never calls ntfy itself, and alert text never holds keys or secrets.
  - The gateway holds an exclusive `flock` on `index.db.lock` while it runs. `rebuild-index` and `drain` take the same lock and refuse while the gateway is up. `status` and `backup-index` are read-only and work at any time.
  6. call `poolbe.New`, run the Task 12 startup order, then `RunGateway(ctx.Context, pool)`.
- Subcommands (see the lock rule above):
  - `pool status --config FILE [--json]` lists nodes, states, objects, bytes, pending deletes and the cap headroom. It exits 2 if the index can't be read.
  - `pool rebuild-index --config FILE`.
  - `pool drain --config FILE [--dry-run] <from> <to>`.
  - `pool backup-index --config FILE <dest>`.
- `build-gw.sh` (itel):
  1. Refuse if `~/src/versitygw` has uncommitted changes.
  2. Run `git checkout -B drawercloud-pool v1.11.0`, then copy the file and `git apply` the patch.
  3. Run `go mod edit -require=github.com/Jahin-Tazwar/drawercloud/pool@v0.0.0 -replace=…=$REPO/pool`, then `go mod tidy`.
  4. Run `CGO_ENABLED=0 GOFLAGS=-p=2 go build -trimpath -ldflags "-s -w" -o ~/bin/versitygw-pool ./cmd/versitygw`.

  It never overwrites `~/bin/versitygw`.

- [ ] **Step 1 (spike):** Prove that s3proxy can stream a **non-seekable** 50 MB `PutObject` to the realme over plain HTTP. Use a 30-line Go program on the itel, piping from `io.Pipe`.
  - Expected: success, and the MD5 on the realme matches.
  - If the SDK rejects an unseekable body without TLS, the fix belongs in `poolbe`: buffer bodies to a temp file on the itel before a remote Put. Record the change here and in DECISIONS.
- [ ] **Step 2:** Clone the repo on the itel (`~/src/drawercloud`, branch `pool`), run `pool/build-gw.sh`, then run `~/bin/versitygw-pool pool --help`. Expected: the usage shows `status`, `rebuild-index`, `drain` and `backup-index`.
- [ ] **Step 3:** Commit with `"pool: versitygw subcommand and build script"`.

### Task 15: Test instance and conformance checker (Claude; the owner watches)

**Files:**
- Create `pool/cmd/s3check/main.go`.
- Create `pool/test/run-test-gw.sh`. It serves `:3300` on 127.0.0.1 plus the tailnet, with the data dir `~/cloud/pooltest/s3`, the index `~/cloud/pooltest/index.db` and the config `~/.config/personal-cloud/pool-test.yaml`. The bucket is `pool-test` on both nodes.

**s3check:**
- Flags: `--endpoint`, `--bucket`, `--creds-file`.
- It prints a `PASS` or `FAIL` line for each check, and exits 1 on any FAIL.
- The checks:
  - put, get and head (1 KiB and 5 MiB);
  - a pre-signed PUT, then a pre-signed GET;
  - a pre-signed PUT with no Content-Length (chunked);
  - multipart 110 MB in 5 pre-signed parts, then complete;
  - ListParts mid-upload;
  - abort;
  - copy within a node and across nodes;
  - ListObjectsV2 with prefix, delimiter and paging;
  - delete;
  - overwrite of the same key;
  - 60 × 2 MiB puts. Then `versitygw-pool pool status` shows the realme holding 10–35 of them.

- [ ] **Step 1:** Run the test gateway and then `s3check --endpoint http://127.0.0.1:3300 --bucket pool-test …`. Expected: every line is `PASS`.
- [ ] **Step 2:** Apply the CORS rule to `pool-test` on `:3300`. Parametrise `set-cors.sh` with the port and bucket, defaulting to today's values. Commit with `"pool: test instance + s3check"`.

### Task 16: Test museum, end to end with real Ente apps (Claude sets up; the owner uses the apps)

**Files:**
- Create `pool/test/run-test-museum.sh`, which mirrors `setup-ente.sh`. It:
  - creates the database `ente_test` in the existing Postgres;
  - generates fresh keys and a JWT secret into `~/.config/personal-cloud/museum-test.yaml`, mode 600;
  - serves `:8081` on the tailnet only;
  - uses the S3 endpoint `:3300` and the bucket `pool-test`;
  - runs from `~/src/ente/server` in the foreground. It only runs during test sessions.

- [ ] **Step 1:** Start the test gateway and the test museum. The desktop app and one phone, pointed at `http://<itel-tailnet-ip>:8081`, sign up a test account.
- [ ] **Step 2:** Upload 30 dummy photos plus one video of 100 MB or more from the desktop, which exercises the CORS preflight and multipart. Upload 10 more from the phone.
  - Expected: every upload succeeds.
  - `pool status` shows objects on both nodes.
  - Every full-size photo and the video open on both apps.
- [ ] **Step 3:** Delete 5 photos and empty the trash. After museum's deletion runs (or a forced cleanup), the objects are gone from the nodes and the index.
- [ ] **Step 4:** Record the results in PROGRESS.md.

### Task 17: Drills: chaos, index and rollback (the owner runs them; Claude guides)

Run on the test instance with dummy files. Write the results in PROGRESS.md. Every expected outcome must hold, or the gate stays closed.

- [ ] **Step 1, kill mid-upload:** kill the realme's Termux during a desktop upload of 20 photos.
  - Expected: the uploads land on the itel or retry.
  - After the realme returns, there are no `writing` rows left after a restart and no half-visible objects, and everything opens.
- [ ] **Step 2, reboot each phone:** everything recovers by itself, and the pending deletes queued during the outage are applied.
- [ ] **Step 3, realme off Wi-Fi for 1 h:**
  - uploads keep working on the itel;
  - realme photos show their thumbnails, but the full size fails gracefully;
  - the node-offline alert arrives once, after 15 min (Task 18);
  - everything opens after the realme returns.
- [ ] **Step 4, fill to the reserve:** create a filler file on the realme until it's within 2 GiB + 50 MiB of its reserve. New uploads land only on the itel. Then remove the filler.
- [ ] **Step 5, index drill:** stop the test gateway, save `pool status --json`, delete `~/cloud/pooltest/index.db`, run `pool rebuild-index`, then run `pool status --json` again. Expected: the same object count and bytes per node, and s3check's list check passes.
- [ ] **Step 6, rollback rehearsal:** `pool drain --dry-run realme itel`, then `pool drain realme itel`, then start **stock** `~/bin/versitygw posix … ~/cloud/pooltest/s3` on `:3300`. Expected: the test museum still opens every photo and the video.

### Task 18: Operations: alerts, backup, docs (Claude)

**Files:**
- Modify `node/phase1/node-health.sh`, using `versitygw pool status --json`:
  - "pool node `<name>` offline > 15 min";
  - "pool index unreadable" (exit code 2);
  - "gateway at reserve" (from the `~/cloud/pool/alerts/gateway-at-reserve` marker, if it was touched in the last 10 min).
- Modify `node/phase1/backup-ente.sh` to add `versitygw pool backup-index` into the encrypted bundle.
- Create `ARCHITECTURE.md` from spec §5.
- Modify `RUNBOOK.md`: node offline, rebuild index, drain, lifting the cap (`rollback_cap: false`), the cutover date and the cap's end date.
- Modify `BACKUP.md`: the index copy and the restore order (DB, then the index, else run rebuild-index).
- Modify `README.md`.

- [ ] **Step 1:** Trigger each alert on the test instance and check that each arrives once on ntfy with no secrets in the text.
- [ ] **Step 2:** Run a backup, decrypt it on the PC with the owner's key (the owner runs the command), and check that the index copy opens. Commit with `"pool: alerts, index backup, ARCHITECTURE/RUNBOOK/BACKUP"`.

### Task 19: Cutover (the owner approves at the gate; Claude runs it)

**Gate (§8.6):**
- Tasks 15–17 have passed.
- The 7-day uptime test has passed.
- A fresh backup and restore drill has passed.
- The owner explicitly says "cut over".

**Files:**
- Modify `node/phase1/run-ente.sh`. The `supervise versitygw` line uses `~/bin/versitygw-pool … pool --config "$CFG/pool.yaml"` in place of `posix --fsync --disableotmp "$HOME/cloud/s3"`. Keep the stock binary as `~/bin/versitygw`, for rollback.

- [ ] **Step 1:** Run the nightly backup by hand and confirm the realme and Drive received it.
- [ ] **Step 2:** Stop museum and versitygw, deploy the new `run-ente.sh` and `pool.yaml` (with `rollback_cap: true`), then start them. In the log, adoption shows about the current object count, and `pool status` shows every node online.
- [ ] **Step 3:** Verify:
  - `/ping`;
  - one upload from each user;
  - an old photo and a new photo opened full-size on the desktop app and on a phone;
  - CORS still set, with a desktop upload passing.
- [ ] **Step 4:** Write the cutover date and the cap end date (cutover + 28 days) into RUNBOOK.md and PROGRESS.md. Push after the placeholder scan. The cap gets lifted only by the owner's decision at the end date.
