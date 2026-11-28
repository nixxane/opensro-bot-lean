# Clean-room spec: icon loader

Behaviour for `core-icons.js`: one function declaration, `assetLoaderMain(self)`, that reads files (skill
and item icons, a few data files) from the live game's own asset packs, the way the game's asset worker
does, and answers requests over a message protocol.

The answer key is `cleanroom/vectors/icons.json` (scenarios in `cleanroom/icons-scenarios.cjs`, replayed by
`cleanroom/icons-harness.cjs`); `node cleanroom/test/icons.test.cjs` must report no differences.

## How it is run (this shapes the code)
The bot turns the function into text and starts it as a worker: `'(' + assetLoaderMain.toString() + ')(self)'`.
When workers can't start, it calls the function on the page with a small host object instead. So:
- **Everything lives inside the function.** No reference to anything outside it, not even the bot's
  helpers: only standard worker globals (`fetch`, `caches`, `crypto.subtle`, `setTimeout`, `clearTimeout`,
  `AbortController`, `TextDecoder`, `Blob`, `Response`, `DecompressionStream`, `Date`) and the `self`
  parameter. Plain script text, English only, nothing else at the top level of the file but the function and
  the header comment.
- The function sets `self.onmessage` and answers with `self.postMessage`.

## Protocol
`self.onmessage(event)` with `msg = event.data`, or an empty object when that's missing:
- `{ op: 'init', origin }`: remember `String(origin || '')` as the origin (every URL fetched and every cache
  key starts with it), and post `{ ready: true }`. Init can come again; the latest origin wins.
- `{ op: 'blob', id, path }`: post `{ id, ok: true, result: <a Blob of the file, type = the asset's mime, or
  'image/png' when it has none> }`.
- `{ op: 'json', id, path }`: only for exactly these paths: `/assets/data/levelData.json`,
  `/assets/data/cosPresentation.json`, `/assets/data/skillData.json`, `/assets/text/textdataname.en.json`,
  `/assets/data/missionPresentation.json`, `/assets/data/questData.json`, `/assets/data/npcpos.json`,
  `/assets/char/roster.json`, `/assets/npc/manifest.json` (compared exactly, case included). Result: the file
  decoded as UTF-8 and parsed as JSON.
- Anything else (other ops, other JSON paths): an error with code `'op'` and message `'Unsupported asset
  request'`.
- Errors are posted as `{ id, ok: false, error: <message>, code: <code> }`.
  A `blob` request without a `path` is looked up as the text `undefined` and fails as not found.

## The game's delivery format
- **Manifest**: `<origin>/assets/packs/manifest.json`, JSON with `assets` (an array) and `groups` (each with
  `packs`). An asset: `path`, `packPath`, `offset`, `length`, `sha256` (hex), optional `mime`, optional
  `stored: { length, encoding }` (stored compressed in the pack), optional `transport: { path, sha256 }` (a
  separate gzip copy of the file). A pack: `path`, `sha256`, `bytes`.
  Only assets with both a `path` and a `packPath` are usable. They're looked up by path **lower-cased**
  (requests are lower-cased too). Packs are looked up by `path`.
- **Pack**: bytes 0–7 are the magic `SROPACK1` or `SROPACK2`, bytes 8–11 a little-endian uint32 header length
  (more than 16 MiB is a bad header). Member data starts at `12 + header length`; an asset sits at that start
  plus its `offset`, and occupies `stored.length` bytes when it has `stored`, else `length` bytes.
- A stored member must have `encoding: 'gzip'` (anything else is an error) and is gunzipped. After any
  decoding, the bytes must be exactly `length` long and hash to `sha256`.

## Fetching (one helper used for every request)
`fetch(origin + url)` with `cache: 'no-cache'` (except the transport copy, see below, which uses
`cache: 'default'`), `credentials: 'same-origin'`, an abort signal, and for ranges the header
`Range: bytes=<first>-<last>` (inclusive). Accept 2xx and 206; anything else is an error code `'http'`, message
`'<url> HTTP <status>'`, with the status kept on the error. For a range answered with a plain 200 (the
whole file), take the requested bytes out of it. A range result of the wrong length is an error code
`'format'`, message `'<url>: short response (<n> bytes)'`. Each request has a timeout after which it's aborted:
error code `'timeout'`, message `'timeout: <url>'`. Any other failure: code `'network'`, message
`'network error: <url> (<the error's message, or the error itself>)'`. An error that already has a code passes
through unchanged. Timeouts: manifest 90 s, pack header 30 s, pack range 45 s, transport copy 60 s.
At most **6** of these member reads (transport or pack, the network part of one asset) run at once; the
others queue in order.

## Gzip and hashing
Gzip with `DecompressionStream('gzip')`. Without it: code `'format'`, message `'the browser cannot decompress
gzip (DecompressionStream missing)'`. A decoding failure: code `'format'`, message `'gzip could not be
decompressed: <message>'`. SHA-256 with `crypto.subtle`, compared as lowercase hex.

## Where a file comes from, in order
1. **The loader's own cache** (Cache Storage, a name of your choice, keyed by origin + a prefix of your choice +
   the SHA-256): used when its bytes have the right length and hash.
2. **The game's verified cache** `'sro-next-verified-v1'`, key `<origin>/assets/.verified/<sha256>`: same
   checks. Open this cache only if `caches.has('sro-next-verified-v1')` says it exists (never create it).
   Each cache is opened (or found missing) once, on first use, and that answer is kept for later requests.
3. **A whole pack the game cached**: when the asset's pack is in the manifest with a `sha256`, and its `bytes`
   are at most 4 MiB, look for the pack under `<origin>/assets/.verified/<pack sha256>` in the game's cache; when
   it's there (at least 12 bytes), cut the member out of it (with the header length from its bytes 8–11),
   decode if stored, and use it when the hash matches.
4. **The network**:
   - with a `transport` copy: fetch it; if it has a `sha256`, the downloaded gzip must hash to it (else code
     `'checksum'`, message `'transport file SHA-256 mismatch: <asset path>'`); gunzip it. Any failure here falls
     back to the pack. (An asset without a `packPath` never gets this far: it isn't usable, see above.)
   - from the pack: the pack's data start is read once per pack path (a range of bytes 0–11, then checked as
     above: wrong magic → code `'format'`, message `'bad pack identifier: <pack path>'`; too long →
     `'bad pack header: <pack path>'`). A failed header read is forgotten so the next request reads it again.
     Then a range read of the member; decode when stored (unknown encoding: code `'format'`,
     `'unknown pack member encoding: <asset path>'`).
   Then the length must match (else code `'format'`, message `'uzunluk tutmuyor: <requested path>'`) and the
   hash (else code `'checksum'`, message `'SHA-256 tutmuyor: <requested path>'`). These two messages are
   kept exactly as they are for now. A verified network result is written to the loader's own cache (stored as
   `application/octet-stream`); the write is fire-and-forget and its errors are ignored.
Cache Storage missing, or any cache call failing, simply counts as "not cached".

**Own cache size.** On the 50th write to the own cache since start (only then), schedule a clean-up 20 s
later: if it holds more than 6000 entries, delete the oldest ones (in `keys()` order) until 3000 remain.
Errors are ignored.

## Which file a path means
After the manifest is loaded: look the path up (lower-cased). When it's not there and the path ends in
`.json`, try the same path with `.gz` added; a file found that way is gunzipped after it's fetched and
verified. A file whose own manifest path ends in `.gz` (any case) is gunzipped too.

## Loading the manifest
One shared download at a time. Up to 3 attempts, waiting 1.5 s after the first failure and 3 s after the
second. An attempt fails when the download fails, the text isn't JSON (code `'format'`,
`'manifest JSON could not be read'`), or there's no `assets` array (code `'format'`,
`'manifest format not recognised (<data.format, or ? when missing>)'`). When all three fail, the last error is
marked as a manifest error, and the shared download is forgotten so the next request starts a new one.
Remember the time of the last successful load, and count successful loads (a "generation").

**Re-reading the manifest** (when packs look republished): if a re-read is already running, wait for that
one. If the manifest was already reloaded since this request read it (a newer generation), or the last forced
re-read was less than 30 s ago, just use the current manifest. Otherwise force a new download (and remember
when).

## Retries for one request
Each request may re-read the manifest once and back off up to 3 times.
- Not in the manifest: when the manifest is more than 2 minutes old and this request hasn't re-read it yet,
  re-read and try again; otherwise fail with code `'missing'`, message `'not found in the game packs: <path>'`.
- An error after the manifest loaded:
  - a manifest error: fail at once (the manifest has its own retries);
  - "stale" (codes `'checksum'` and `'format'`, or `'http'` with status 404, 410 or 416) and no re-read yet:
    re-read the manifest (a failing re-read is ignored), then try again;
  - "stale" after the re-read, or "transient" (codes `'timeout'` and `'network'`, `'http'` with status 500 or
    more, or an error without a code), while fewer than 3 waits have been used: wait 0.7 s, 1.4 s, 2.8 s (×2
    each time), then try again;
  - anything else: fail with that error.
