<!-- nexxo-fp: 3d1e96ca -->

# PR 5 production proof and desktop capture audit

Codex / GPT-6. Requested publication of existing production evidence and diagnosis of grey frames and stale checkout on desktop Chrome. No application changes or production writes. This log is the only new worktree file.

[Production comment](https://github.com/duydlam/nexxo-payment-links/pull/5#issuecomment-7886663197) links to the reviewed production report and screenshots on the separate evidence branch codex/pr5-production-proof at 683f86f8733d8e5c3d4eed631886c82ea230a080. Verified all 16 images and report after publication. Evidence branch CI succeeded.

## Local reproduction

Headed Chrome 159.0.8154.108, temporary profiles, CDP, real clocks, isolated Docker Compose. Local web bundle SHA-256 540a71950fa629a1f94e8397fb6babad5190955a09b1e8188aea4a0f66c15846 matched the deployed PR 5 asset. Reviewed checkout.tsx timer and visibility/focus handling. All times UTC on 2026-12-20. Observer recorded DOM changes while hidden.

| Run | TTL   | Deadline     | DOM expired  | Delta  |
| --- | ----- | ------------ | ------------ | ------ |
| A   | 60 s  | 12:28:10.466 | 12:28:11.302 | 836 ms |
| B   | 60 s  | 12:29:28.335 | 12:29:29.305 | 970 ms |
| C   | 600 s | 12:40:41.060 | 12:40:41.296 | 236 ms |

A screenshot guard rejected the initial viewport in A. B and C included screenshots. PostgreSQL confirmed all three expired. In C, Chrome accessibility and DOM showed expired and no charge buttons at 12:40:48.431 while hidden. Focus returned at 12:40:53.416 and visibility at 12:40:53.594. No reload. One checkout GET and zero payment POSTs.

In C, Page.captureScreenshot with fromSurface=false produced three identical 3600x2084 solid RGB(35,34,35) frames before and after expiry, SHA-256 e4c3f9cd39adbe59e8db100aab7be70ff8a70610e611b60b4725217136c65b8b. Adjacent fromSurface=true captures showed unpaid and expired (5285 and 5070 colors). Even in normal window mode view capture looked blank while the surface showed checkout. Confirmed by visual inspection, ImageMagick and shasum.

The local grey frame depends on capture path. The earlier production desktop accessibility reading of unpaid remains unexplained. No synchronized production DOM trace, no access to that same desktop capture path in the temporary profile, different display size. No evidence here of an expiry regression. Closed temporary browser and removed only nexxo-fullscreen-test containers, volumes and network. Existing local stack remained running.

## CDP samples

| Command         | UTC                      | Window     | Visibility | Focus | DOM     | Charge buttons | GET | POST |
| --------------- | ------------------------ | ---------- | ---------- | ----- | ------- | -------------- | --- | ---- |
| startA          | 2026-12-20T12:27:10.566Z | fullscreen | visible    | true  | unpaid  | 2              | 1   | 0    |
| away            | 2026-12-20T12:27:11.052Z | fullscreen | hidden     | false | unpaid  | 2              | 1   | 0    |
| mid             | 2026-12-20T12:27:30.801Z | fullscreen | hidden     | false | unpaid  | 2              | 1   | 0    |
| hidden          | 2026-12-20T12:28:14.524Z | fullscreen | hidden     | false | expired | 0              | 1   | 0    |
| back            | 2026-12-20T12:28:15.817Z | fullscreen | hidden     | true  | expired | 0              | 1   | 0    |
| startB          | 2026-12-20T12:28:28.440Z | fullscreen | visible    | true  | unpaid  | 2              | 1   | 0    |
| ax              | 2026-12-20T12:28:28.447Z | fullscreen | visible    | true  | unpaid  | 2              | 1   | 0    |
| pic-full-before | 2026-12-20T12:28:29.074Z | fullscreen | visible    | true  | unpaid  | 2              | 1   | 0    |
| away            | 2026-12-20T12:28:29.088Z | fullscreen | hidden     | false | unpaid  | 2              | 1   | 0    |
| probe           | 2026-12-20T12:30:05.201Z | fullscreen | hidden     | false | expired | 0              | 1   | 0    |
| ax              | 2026-12-20T12:30:09.472Z | fullscreen | hidden     | false | expired | 0              | 1   | 0    |
| back            | 2026-12-20T12:30:10.504Z | fullscreen | visible    | true  | expired | 0              | 1   | 0    |
| ax              | 2026-12-20T12:30:12.085Z | fullscreen | visible    | true  | expired | 0              | 1   | 0    |
| pic-full-after  | 2026-12-20T12:30:12.712Z | fullscreen | visible    | true  | expired | 0              | 1   | 0    |
| startC          | 2026-12-20T12:30:41.162Z | fullscreen | visible    | true  | unpaid  | 2              | 1   | 0    |
| ax              | 2026-12-20T12:30:41.167Z | fullscreen | visible    | true  | unpaid  | 2              | 1   | 0    |
| view-before     | 2026-12-20T12:30:41.587Z | fullscreen | visible    | true  | unpaid  | 2              | 1   | 0    |
| surface-before  | 2026-12-20T12:30:41.729Z | fullscreen | visible    | true  | unpaid  | 2              | 1   | 0    |
| away            | 2026-12-20T12:30:41.744Z | fullscreen | hidden     | false | unpaid  | 2              | 1   | 0    |
| ax              | 2026-12-20T12:40:48.431Z | fullscreen | hidden     | false | expired | 0              | 1   | 0    |
| back            | 2026-12-20T12:40:53.444Z | fullscreen | hidden     | true  | expired | 0              | 1   | 0    |
| ax              | 2026-12-20T12:40:55.413Z | fullscreen | visible    | true  | expired | 0              | 1   | 0    |
| view-after      | 2026-12-20T12:40:55.782Z | fullscreen | visible    | true  | expired | 0              | 1   | 0    |
| surface-after   | 2026-12-20T12:40:55.930Z | fullscreen | visible    | true  | expired | 0              | 1   | 0    |
| view-repeat     | 2026-12-20T12:40:56.262Z | fullscreen | visible    | true  | expired | 0              | 1   | 0    |
| normal          | 2026-12-20T12:40:57.894Z | normal     | visible    | true  | expired | 0              | 1   | 0    |
| ax              | 2026-12-20T12:41:00.024Z | normal     | visible    | true  | expired | 0              | 1   | 0    |
| view-normal     | 2026-12-20T12:41:00.330Z | normal     | visible    | true  | expired | 0              | 1   | 0    |
| surface-normal  | 2026-12-20T12:41:00.447Z | normal     | visible    | true  | expired | 0              | 1   | 0    |
| view-normal2    | 2026-12-20T12:41:07.272Z | normal     | visible    | true  | expired | 0              | 1   | 0    |
| surface-normal2 | 2026-12-20T12:41:07.389Z | normal     | visible    | true  | expired | 0              | 1   | 0    |
