# HHC Public Web

Next.js public website for `www.alive.org.tw`.

## Private recording covers

Member recording cards, live thumbnails and playback posters use authenticated,
same-origin cover reads, independent of playback sessions. After current account,
entitlement and resource checks, private JPEGs reuse an account-bound memory and
IndexedDB cache keyed by recording/capture and cover revision. Returning to a page
reuses the image immediately; reopening the browser restores it from IndexedDB
without downloading unchanged bytes. HTTP responses remain no-store; covers never
pass through the public Next image optimizer or service-worker response caches.

Reusable entries are bounded to 64 images / 32 MiB and at most seven days, capped
by recording/capture expiry. Mounted viewers retain their URLs through eviction.
Logout, account change and authorization denial clear or invalidate the relevant
private scope, including cross-tab changes and late downloads. Storage failure
falls back to memory; unavailable images keep the placeholder and never block
playback. The cache does not provide offline access to recordings or their lists.

## License

The source and first-party content are publicly visible but remain all rights
reserved. See [LICENSE](LICENSE) and [ASSET_RIGHTS.md](ASSET_RIGHTS.md).

## Local development

```sh
NODE_AUTH_TOKEN="$(gh auth token)" corepack pnpm install
corepack pnpm dev
```

Environment:

```dotenv
HHC_WEB_API_BASE_URL=http://127.0.0.1:8081/api
ACCOUNT_API_PROXY_TARGET=http://127.0.0.1:8080
NEXT_PUBLIC_WEEKLY_READER_ENABLED=false
NEXT_PUBLIC_ACCOUNT_SITE_URL=http://account.hhc.test:5173
NEXT_PUBLIC_ACCOUNT_AUTHORIZE_BASE_URL=http://account.hhc.test:5173/api/account/v1
```

`HHC_WEB_API_BASE_URL` is server-only. `ACCOUNT_API_PROXY_TARGET` is only for
local same-origin Account API proxying; production routing belongs to
`api-gateway`.

Set `NEXT_PUBLIC_BOOKING_SITE_URL` and `NEXT_PUBLIC_ADMIN_SITE_URL` when
using a custom development hostname such as `www.hhc.test`. Hosted production
and test sites use their matching Booking and Admin hosts automatically.

Online bulletin reading is disabled by default. Set the build-time
`NEXT_PUBLIC_WEEKLY_READER_ENABLED=true` only after private-interaction/offline
acceptance and human approval of watermark readability. This gate does not grant
member access and does not disable the existing PDF download workflow.
Production builds use the repository variable `WEEKLY_READER_ENABLED` (default
`false`) to set that build argument. Changing a runtime Container App environment
variable cannot enable an already-built browser bundle; activation requires an
approved CI/CD release after those acceptance gates.

Explicit offline saves use account-bound IndexedDB with the server's seven-day
receipt, hash-verified resources and an atomic active-revision pointer. Native
Web Locks and logout epochs reject stale cross-tab writes. Clock rollback,
expiry and unmarked 404s lock retained data; only the owner's marked unavailable
response purges it. Logout/account change removes local copies. Cache Storage
contains only code-owned public assets and a generic, content-free reader shell;
member APIs and Authorization-bearing requests remain network-only. An offline
installed launch opens the saved-content list, never cached personalized HTML.
Unsupported browsers keep online reading; storage failure never deletes an
existing download to make room. Pinned renderer v1 and its immutable assets must
remain available across app upgrades for retained saves.

## Verification

Banner glyph regression tests use the same build-only FontTools/Brotli tools as
`scripts/subset-display-font.sh`: install `fonttools==4.60.2` and `Brotli==1.2.0`
in a Python virtual environment before running tests. After changing banner
translations, regenerate the checked-in subsets with that script.

```sh
corepack pnpm test:run
corepack pnpm lint
corepack pnpm build
docker build --secret id=npmrc,src="$HOME/.npmrc" -t hhc-web:local .
```

The image includes an optional internal HTTPS receiving listener on port 10001.
ACA terminates TLS before this listener. It forwards streamed HTTP to the
unchanged Next/Dapr app port 10000. The receiving listener stays inactive unless
`HHC_WEB_INGRESS_AUTH=true`. Enable it only with a valid 64-character lowercase
hex `HHC_WEB_GATEWAY_TOKEN` and optional `HHC_WEB_GATEWAY_TOKEN_NEXT` for rotation.
Malformed enabled configuration fails startup. This source change does not
enable ACA ingress or select the listener in Gateway.

Direct requests use `X-HHC-Web-Gateway-Token`. The listener rejects missing,
wrong, repeated and mixed Dapr credentials, then removes service credentials and
Dapr caller headers before forwarding. Exact GET/HEAD `/health` stays probeable.
The original Dapr app channel remains separate. This preserves Next's internal
image-optimization requests, which omit request headers. The image fixture
checks authenticated SSR, assets, local image optimization and SIGTERM drain. The Node wire
test covers body/path encoding, Range/206, redirect passthrough and cancellation.
For authenticated Gateway requests with a valid request ID, the listener emits
one `hhc_web_internal_ingress_failure` event on 5xx or an incomplete response.
The event distinguishes a Next response, an upstream transport error and a
downstream close. It includes bounded correlation and elapsed/header timings
without the URL, headers, credentials or raw error.
Use a reviewed producer ingress/credential preview and verify both listener and
Dapr paths before switching any Gateway route.

Known image-optimizer and localized maintenance requests also emit a bounded
summary on failure or at one second. These measure listener-to-response wall
time, including loopback and Next; headers/body are separate, and framework image
cache/read/transform internals remain unmeasured. Existing failure events remain
one event per request. Sampling does not control these summaries.

Maintenance server rendering uses React's request cache and `after` for one
fixed-size cumulative content headers/body summary after completion. The existing
public JSON buffering, ISR, cancellation and deadline behavior are preserved.
Fetch timing includes Next's Data Cache wait; parallel work totals are not wall
time. In-flight phases are explicit, and late completion cannot emit again.
Numeric HTTP status counts distinguish projection fallback from service failures;
transport/body failures take precedence over a generic HTTP error, with
cancellation/deadline retained above both. Counts contain no per-call details.
Render and listener observations correlate by the existing trace context;
without a trace, the render has its own bounded technical observation ID.

The runtime serves `GET /health` on port `10000`.

CI and release run the full tests and lint, then compile Next.js inside the runtime
image build. Static budgets inspect that image's actual JavaScript, CSS and public
assets, with source font declarations mounted read-only; missing compiled chunks
fail verification. Release checks use the immutable production image and its build
configuration. A second host compilation is unnecessary. New commits supersede
only older runs of the same PR; production releases are never cancelled this way.

### Public Home rendering

Public Home pages use on-demand ISR with a 60-second revalidation interval.
Builds do not require a reachable CMS. Successful HTML and RSC output is reused;
failed Home, layout or legacy-location reads do not replace the last successful
page with an empty or migration fallback. Without a successful cache entry, an
upstream failure returns an error and a later request can retry.
The analytics Suspense fallback retains the server-rendered content while its
search-parameter hook hydrates; caching must not turn Home into an empty shell.

Revalidation is request-driven and runs in the background; 60 seconds is not a
hard publication/removal deadline. Native Link prefetch and browser back/forward
may reuse client-side content independently. Caches are per replica; private and
member reads retain their existing authorization and no-store policies.

The deployment template keeps 0.5 vCPU / 1GiB and 1–8 replicas, with CPU utilization
target 50% and HTTP target 20. Either rule can request scale-out. Rule evaluation
and replica startup take time; the HTTP target is not a request admission limit.

The service template manages only the Website Container App. Its managed identity,
ACR access and shared environment belong to azure-infra and are referenced as
existing resources; release does not redeploy them.

## Production image handoff

The build stamps a per-artifact Next.js deployment ID (a 40-character release
tag). The root client checks `/version` without credentials every three
minutes while visible, and on return or reconnect when due. A mismatch triggers
one same-URL document reload per tab and artifact pair when no protected operation
is in progress. The route is no-store and reports the serving image's build ID;
Next's built-in navigation protection remains in place. The private ingress marks
Flight responses (including prefetches) private and no-store. Versioned reader
assets keep exact cache keys for offline use. Ordinary tagged website assets use
the browser HTTP cache. Older saved reader shells and their assets stay intact.

The build reads the serving revision and up to two more recent distinct healthy
runtime digests. It adds only their original hashed JS, CSS, images and fonts.
Current files win. A private file list outside the static tree prevents recursive
retention and separates the 24 MiB history limit from current delivery budgets.
An unavailable selected image blocks the build. No previous application code
runs during assembly. For acceptance, check a previous chunk over HTTPS and
navigate from an older page to confirm a fresh document on version mismatch.

The main Release runs full verification and `prepare_image` in parallel. Image
preparation compiles once with production flags and secret mounts, injects debug
IDs locally, and scans the immutable runtime image. Source maps are stripped in a
separate build stage before runtime files are copied, so no runtime layer contains
them. The same cached compilation exports a static-only source-map image to the
existing private ACR; it is a retry artifact, never a website runtime or public
GitHub artifact. No new Azure resources or permissions are created.

`upload_sourcemaps` pulls that exact private digest, checks its build/release ID,
and uploads it to Sentry independently. Its failure remains a failed job with a
summary; re-run only that failed job to retry the same maps without rebuilding or
redeploying the website. Deploy still requires successful verification and scanned
image preparation, with its existing artifact guard, provider preview, smoke and
rollback. Sentry publication and runtime deployment have separate outcomes; a
successful deployment does not imply source-map publication succeeded.

PR CI uses a noncredential fixture to generate real maps without contacting Sentry,
checks that the private artifact contains them and the runtime image does not, and
retains its image scan. Actual release duration is measured separately.
Production releases require a healthy serving Gateway revision with the website
credential bound. Gateway sends website traffic to private HTTPS and Next.js uses
private CMS HTTPS for server-rendered content. The readiness probe reaches Next.js
through the private ingress listener on port `10001`. The existing release smoke
checks the public website, Admin weekly assets and CSP reporting.

## Member video playback

The navigation entry requires both `NEXT_PUBLIC_MEMBER_VIDEO_NAV_ENABLED=true`
(release variable `MEMBER_VIDEO_NAV_ENABLED`) and the independent
`video.meeting-recordings.access` entitlement. Hiding navigation is not an
authorization boundary; list, grant, and media requests retain their checks.

The focused player supports Space/K, arrows (5 seconds), J/L (10 seconds), M,
and F. Surface single-click toggles playback immediately; double-click restores
the preceding playback/live-follow intent before toggling fullscreen. Keyboard
and toolbar actions remain immediate. Form controls keep native keyboard behavior.
The settings menu has playback-speed and quality submenus, selected checkmarks,
keyboard navigation and a back action, contained within the fullscreen player.
In the HLS.js player, Auto starts with the lowest available rendition (480p when
present), then keeps adapting to measured bandwidth and buffering. Restored manual
quality is preserved. Native HLS chooses its own starting rendition.
Auto shows the rendered resolution only when HLS or native video reports it. Explicit quality changes rebuild the MSE buffers
and restore position, pause state, and speed; commands made during that brief
reload take precedence. This prevents cached lower-quality frames and stale
end-of-stream work from shortening the replay timeline. Fullscreen contains
the entire player and its pseudonymous watermark; the watermark discourages sharing, not screen capture.

Live watch routes prepare playback automatically. Both live and VOD attempt audible
playback and retain a neutral Play fallback when browser autoplay is blocked;
they never silently mute. Media-error Retry retains the latest position, pause
intent, speed and quality, including commands during rendition reattachment.
Finished VOD exposes Replay without starting another recording or acquiring a
new session. Live end-of-stream retains DVR and the explicit recording handoff.

For recordings with a ready audio derivative in the initial playback grant, the
normal controls drive continuous audio and synchronized video. Backgrounding pauses
video presentation while audio continues; returning synchronizes the picture. No
mode switch or readiness UI is shown. Recordings without a ready derivative retain
ordinary video playback. Physical lockscreen behavior requires device acceptance.

Live playback uses the same protected session's 480p HLS rendition for background
audio, retaining its video bandwidth. Controls, DVR position, live-follow intent
and telemetry follow the active media element; session expiry, revocation and
unmount stop both elements. Locking and unlocking can briefly pause playback.
This adds no mode switch or separate audio-production requirement for live streams.

Timeline previews lazily request `previews/index.vtt` and bounded 160×90 sprites
inside the same authenticated playback session. Asset API generates them from
validated HLS, including existing ready packages. A missing preview does not
block playback. Release that producer before this UI; do not proxy private
sprites through Next Image or expose public object URLs.

The library uses three thumbnail/title/date cards per desktop row and loads
cursor batches of twelve on scroll, with an accessible manual load/retry button.
Live events appear first in the same grid with a top-right live badge. The watch
page places the player and description beside the newest ten other recordings;
recommendations move below the player on narrower screens. Only the Taipei upload
date appears below recording titles; live events show their start date.
Mobile browse uses a compact hero. In portrait, the same watch player stays visible
through descriptions and recommendations, using measured top chrome and its
existing hide/search state. Short available viewports and landscape use normal
flow. The touch timeline has a separate 44px hit row; cancelled or lost-capture
scrubs do not commit. Watch links omit the source search query; searching again uses the header search
field. Search depth and scroll position are not cached for returning to results.

Live playback retains the available DVR timeline and replaces the numeric time
display with a live indicator/button. It is red at the current verified live edge
and gray during paused or earlier playback; pressing it resumes at the latest
available position. Stopped events keep their distinct status and disable return.

Search implementation and producer-first release gates follow the
[companion search plan](https://github.com/HallelujahHomeChurch/hhc-web/pull/167).
Banner font regeneration includes the member-video strings in all five locales.

## Header search and mobile navigation

The mobile bar has two content slots, an optional delegated small-group management slot,
and an account slot on the right. Management follows recordings and precedes My. The first
slot prefers authorized literature ministry over news; the second prefers enabled,
authorized recordings over About. Hidden projected items are omitted. The brand
returns to the video library from watch pages; on the library and other pages it
returns to the site home. Public news/About
remain available on the home page and in the footer. Desktop navigation retains
its existing destinations; simplified legal pages retain header account access.

Search is visible to every visitor and enabled on member-video library,
result and watch routes, and authorized small-group unit directories. Other pages show a disabled trigger until their search
behavior is implemented. Video submissions update the URL `q` and search literal
words across published titles and descriptions after membership, entitlement and
legal checks. Results use fresh cursor batches; watch recommendations stay
unfiltered and preserve the source query when returning to results.

The shared field keeps draft entry, clear, close, focus restoration and IME
handling. Mobile expansion covers the entire header row with an opaque surface;
desktop expansion replaces center navigation only when both cannot fit. Global
search and subtitle indexing are outside this change. UI and SDK 1.0.49 must be
published and pinned with a fresh registry lockfile before this draft can merge;
local preview dependencies are never committed.

## LINE browser handoff

LINE page requests use a separate branded handoff route before the normal page,
Account providers or CMS metadata render. An internal rewrite keeps the original
browser URL, including its query and fragment, for the external-browser link.
Cancel and Escape leave the branded page with retry and manual LINE-menu guidance;
they never enable the original page. Ordinary browsers and link-preview agents
retain normal routing. API, static assets, health and the OAuth callback are not
intercepted. Handoff responses are private/no-store and noindex. Account and Admin
have independent browser policies. Actual iOS/Android LINE transfer behavior still
requires device acceptance.

## Office integration

The HTTPS-only Windows Docker Desktop stack is documented in
[the office Compose runbook](docs/runbooks/office-compose.md).

## Legal documents and optional analytics

The existing privacy and terms URLs prefer immutable common publications; an
unpublished snapshot (404) uses the existing public CMS projection during rollout.
Private supplements are fetched only in the browser after authentication and
fresh server-side membership qualification, with no-store responses. No private
copy is embedded in the frontend or server-rendered page.

`NEXT_PUBLIC_GA_MEASUREMENT_ID` stays unset until the reviewed disclosure is
published and automatic enhanced measurement is disabled in the GA stream.
Only production `www.alive.org.tw` is eligible. The shared analytics choice must
be explicitly granted; refusal does not affect required services. Public routes
use fixed categories, and sensitive routes or any query/fragment are excluded.
A document that started GA reloads before mounting an excluded destination.

## Church statement preferences

“Do not show again” hides only the current published version. Signed-in users
share the Website API preference across devices and Account; anonymous users
share version storage only within their browser. Auth bootstrap and preference
lookup finish before the automatic popup opens. Focus, visibility and visible
60-second polling refresh state. The existing popup publication window remains
enforced; the statement strip and article remain available.

Website client and bulletin UI use exact published frontend-platform v1.0.52
packages; browser preferences retain v1.0.47. All use the registry lockfile.

The bulletin reader accepts V8 alongside frozen V1–V7. V8 reuses V7's assets;
the Simplified font allowlist includes only their pinned Traditional body/bold fallback, retaining
account, edition, revision and offline-expiry checks. Deploy this consumer before
enabling V8 production; upgrading the renderer does not activate the reader.
V7/V8 Simplified offline saves have a 40 MiB streaming limit to accommodate 35.3 MB
of pinned fonts/assets; all other saves retain 32 MiB. Failed staging never
replaces an existing offline revision.

## Live thumbnails

Live cards, member search/recommendations and the live player poster share the
private cover cache described above. Recording, capture and immutable cover
revision identify each image; capture expiry remains 24 hours after creation.
A temporary refresh failure keeps the previous valid image. HHC branding covers
the no-image state. Live-following, DVR, ABR and playback grants are unchanged.

Consumer release requires the reviewed and published shared Website client plus
CMS/Gateway live-cover producers. Local packed verification is not production or
physical OBS acceptance.

## Delegated small-group management

Localized `/organizations`, unit and member routes reuse the Account session runtime,
Operations/notification contracts and management UI. Entry uses the site's banner;
inner pages retain compact controls and header member search. Navigation display reuses
the account-scoped presentation cache; page mounting requires fresh church membership
and delegated responsibility. Cached navigation hints never authorize access. Private reads are client-only and no-store,
and routes are noindex/nofollow and excluded from sitemap and analytics.

Gateway must release the exact WWW management/notification allowlist before WWW;
Account's compatible API routes remain during rollout. Release the Account management UI removal last. Business APIs and notification click destinations are unchanged.

### Shared live player

The application consumes `@hallelujahhomechurch/ui/player` and
`@hallelujahhomechurch/ui/player.css`. Its player regression suite lives with the implementation; this
application retains member grant, cookie renewal, watermark, telemetry, public
media-origin and live-to-VOD orchestration tests. Studio uses the same controls
with a separately scoped staff-preview grant.

The application pins the published shared package and registry lockfile exactly.
Dependency upgrades must update the exact-version assertion and pass consumer CI.

Live follows a point 90 seconds behind the verified playable end. The viewer
live indicator, seekbar endpoint and explicit return action share that target.
Fresh automatic playback waits for that reserve; explicit DVR, saved playback
state and ended short captures remain usable. The 2–3 minute end-to-end latency
goal still requires producer/verification and
real-device measurements; increasing holdback cannot cure sustained backlog.

### Live renewal and viewer diagnostics

Each watch lookup has its own 15-second deadline. A timeout aborts the
request and releases the poller for its existing backoff or a foreground
retry. Late responses cannot restore an old watch after access is denied.

Cold entry and each renewal have a 15-second ceiling covering the grant
and cookie exchange together. Five-minute grants normally renew at four
minutes. Shorter windows leave room for a second attempt where possible.
Transient failures back off from five seconds with 1–500 ms of positive
jitter. Initial entry and renewal allow eight transient retries at 5, 10,
20 and then 30 seconds, covering at least 185 seconds. A pending retry
survives grant expiry. Expiry immediately stops and unloads media until
a fresh grant and cookie exchange succeed. Foreground playback can resume
with the same viewer scope and DVR intent. Paused playback stays paused.
The three-segment readiness threshold applies even during interrupted
startup. Preparation conflicts have a separate five-retry limit.

A fatal media error arms one rebuild after the next successful cookie
exchange. Reconnecting or returning to the foreground can bring that
exchange forward without bypassing an existing grant backoff. The player
earns another automatic repair after ten seconds of continuous playback.
An immediate second failure leaves a manual retry inside the player, including
container fullscreen. An ambiguous watch projection withholds playback until
a fresh grant and cookie exchange succeed, even if watch status recovers
first. A DVR restored while hidden waits for foreground before remounting.
Rebuilds retain the active viewer's mute and volume settings in memory.
On a restored native HLS video, the ten-second foreground watchdog also
accepts frame observations from playback quality when frame callbacks
stall. The fallback requires advancing media time and additional undropped
frames. Observation timestamps approximate the presentation instant.
The last signed second of a replay is final even when the CMS cutoff has fractional seconds.
A denial or replay cutoff stops recovery. After exhaustion viewers can
retry manually or reconnect on a network or foreground event. Live cookie cleanup runs in order with exchanges.
A pending DELETE is aborted after five seconds before the next exchange
can start. The catch-up message requires a recovering projection
and verified media advancing faster than its publication clock. The message
expires after 30 seconds without new evidence.

Sentry can receive up to three cumulative live summaries per mount, separately
from seek diagnostics. The third slot is reserved for an accepted or denied
renewal. The summary contains a foreground stall count, total
foreground waiting seconds, the latest completed stall duration in milliseconds
and a renewal outcome. It excludes startup, pauses, seeks and hidden playback.
Counts saturate at 1,000 stalls, 24 hours of waiting and one hour per recovery.
These samples cannot establish unique viewer counts or whole-session totals.
Both the reporter and the outgoing event filter project only these fields.
Optional local event capture still requires the session storage setting
`hhc.playbackDiagnostics=1`. Its in-memory events never enter the summaries.

### Seek diagnostic rollout

The member-video wrapper supplies a bounded diagnostic callback to the published
shared player (`1.1.2`). Collection becomes active through the normal consumer
release. Package publication and CI do not establish real-device acceptance.

The reporter allows at most three observations per mounted player. Both the
callback boundary and Sentry `beforeSend` strictly project allowlisted numeric
state and error enums; player events discard automatic identity, request,
breadcrumb, trace and error context. A bounded encoded observation survives
Sentry's shallow normalization and is validated again before transmission.
No media URL, recording/account/session identifier, watermark, raw error,
headers, credentials, pixels or audio are sent. This observes rapid seeks;
it does not fix or alter decoding, seeking, playback rate or recovery.


## Bulletin replacement continuity

A reader can accept a newer edition while keeping ambiguous offline changes and
their original quotations in the issue's personal collection. Proven unique
text/range matches rebase automatically; retained items can be read, exported or
optionally positioned later. Possibly-sent requests still resolve their original
fingerprints before rebase. Account, receipt, epoch and atomic replacement checks
remain enforced; logout/removal includes retained unsynchronized work.

Retained intents use a single backward-safe stored queue representation: older
reader tabs still encounter an unresolved recovery entry and cannot silently
replace authored data during cloud refresh. New readers keep these separate from
the active write queue. No database-version reset or reader-data purge is needed.

This source PR requires the reviewed shared UI/SDK to be normally published and
pinned with real registry locks before merge. Local packed candidates are not a
package release or installed-device/offline acceptance. Ship consumer support
before activating V11 conversions, and start rollout with the accepted previous
issue; no bulk latest/old-issue reconversion is implied.

### Public SSR content deadline

`publicContentClient()` is scoped to one content resolution. Its first read starts
one 35-second deadline shared by fallback reads on that client, covering headers
and body consumption. The adapter buffers public JSON before returning it to the
SDK and bounds its own wait even when Next detaches revalidation from the caller
signal. Next-owned background revalidation may continue after the caller stops
waiting; this is not a guarantee that its network work is cancelled. This is a
conservative compatibility ceiling based on the
public API server's 30-second response write limit plus 5 seconds for transport/body
completion, not a measured latency target. Go WriteTimeout does not bound handler
or SQL execution; the client deadline bounds this SSR resolution. Do not store this client globally:
create it per resolution as the existing feature adapters do. An exhausted
budget rejects subsequent fallback requests before sending them; no retries are
added. Request and fetch-init cancellation signals are both honored.

Cached reads keep `next.revalidate: 60`; fresh reads keep `cache: 'no-store'`.
Explicit cancellation opts out of Next's render request memoization, while the
persistent Data Cache remains enabled for cached reads. Home failures still
propagate for ISR to retain the last successful page; About treats timeout as
an availability failure under its existing migration fallback. This budget is
per content resolution, not an entire page render or stream deadline. Gateway's
60-second proxy read timeout measures inactivity, not total response duration.

The release scans each immutable runtime image once for vulnerabilities and
secrets. The same versioned report supplies the gate and summary; malformed,
wrong-artifact and failed scanner output fail closed. High/Critical secrets and
vulnerabilities with fixed status or a fixed version block release; unfixed
vulnerabilities remain summarized. Source scans, image startup/static checks,
sourcemaps and rollback remain separate.

### Server content tracing and its trust boundary

The existing Sentry 10.75.2 server SDK records `public-content.read` spans around
bounded content reads and native `http.client` spans for actual network work.
An active request context is the parent; work without one starts a new trace.
Next background revalidation can outlive the request. Server-only
`traceLifecycle: 'stream'` sends completed spans independently so these late
children are not lost when the request ends. It uses the installed SDK, not a
custom context store or worker. Browser tracing remains unchanged.

The pinned Sentry SDK extracts `sentry-trace`, while its `propagateTraceparent`
option adds W3C output. [Gateway PR #214](https://github.com/HallelujahHomeChurch/api-gateway/pull/214)
therefore derives a canonical Sentry header **only for the website upstream**
from its validated W3C context, and removes incoming baggage/tracestate. This
bridge is diagnostic context, never authenticated identity or audit provenance.
Without it, the site still serves content and starts a new trace; continuity
requires both changes. Website-first deployment is compatible, then the Gateway
bridge completes the chain. Direct private callers are not a replacement for
that public trust boundary.

Only the configured content API origin and path boundary receive trace headers.
The SDK adds W3C/Sentry/baggage at the native transport, after Next computes its
cache key; no visitor ID or dynamic trace header is added to cached fetch input,
and no `next/headers` call changes static rendering. Cache hits have a local read
span but no fictitious network span. Stale refreshes use the triggering active
context or a new root, not the cache creator's identity. The real network span
records a single validated CMS response `X-HHC-Request-ID` as `hhc.api_request_id`
(the existing `[A-Za-z0-9._:-]{1,128}` diagnostic contract). Legacy `X-Request-ID`
is used only when the canonical header is absent; malformed or duplicate canonical
values never fall back to it. It does not generate
mutation audit IDs. Producer redirects fail instead of following trace context
to another service. Existing error handling and the shared 35-second budget
remain in effect; Next-owned background network work may continue after the
caller stops waiting.

Server tracing defaults to a **1% probability**, configured by optional
`SENTRY_TRACES_SAMPLE_RATE` in `[0, 0.1]`; invalid values fail startup when Sentry
is enabled. Zero disables trace export while preserving error reporting.
The release workflow reads the repository variable of the same name, validates
it before Azure actions, and passes it to the service-owned Bicep environment.
The existing rollback copies the previous ready revision, including its prior
environment; it does not reapply the candidate sampling value. Repository Bicep
and the central infrastructure owner still require the documented ownership
handoff before either owner changes this setting outside this release path.
The sampler does not inherit an inbound sampled flag. The Gateway must also
remove baggage: Sentry's incoming `sample_rand` can otherwise influence the
random draw. This is a sampling probability, not a hard quota. For 10,000
independent roots, 1% means about 100 sampled traces in expectation. If each
sampled trace averages F framework spans, R content-read spans and M actual
network spans, expected export is about `100 × (F + R + M)` spans (for example,
F=3/R=2/M=1 gives about 600). Cache hits reduce M. These are planning examples,
not measured volume or cost savings; error-event reporting is unchanged.

Optional server-only `SENTRY_DSN` overrides the existing public DSN fallback.
The configured repository DSN was verified as a Sentry SaaS ingest endpoint
without exposing its value. The [pinned SDK option](https://github.com/getsentry/sentry-javascript/blob/10.75.2/packages/core/src/types/options.ts)
and [official streamed-span documentation](https://docs.sentry.io/platforms/javascript/guides/node/tracing/streamed-spans/)
support this lifecycle. Streamed spans bypass `beforeSendTransaction`, so
`beforeSendSpan` applies the existing text redaction and strips user fields,
request payloads/headers and URL query attributes before span-v2 serialization.

`server-tracing.node.test.ts` exercises real SDK exports and installed Next
cache/revalidation code, including late completion, concurrent parents, exact
propagation targets, redirects, invalid response IDs and serialized privacy.
`scripts/test-content-tracing.mjs` runs the built Next server with local API and
Sentry fixtures, proving gateway-compatible 01/00 contexts, new-root fallback,
shared Data Cache and actual span-v2 HTTP payloads. CI and release run it against
their existing image with network disabled; it does not build another artifact
or contact Sentry production. Production sampling volume, SaaS ingestion/UI,
actual scheduled ISR and end-to-end rollout smoke remain release acceptance;
Go API diagnostic correlation is not a claim that those APIs export spans.


### Release verification without remote execution

The release verifies the exact immutable image and candidate revision through ACA
metadata (ready, active, Healthy, Running and 100% serving traffic where ingress is
configured), then retains the public HTTP acceptance contracts. It creates no
verifier resource and opens no Azure console. Public channel or contract failures
block acceptance; they do not by themselves prove the application is unhealthy.
Recovery requires a successfully observed failed deployment or the exact candidate
in Failed/Degraded/Unhealthy state. ARM query failures and incomplete identity/traffic
proof remain unverified and fail the release without automatic rollback.
Existing database/migration and resource-specific recovery boundaries remain.
This gate does not claim an in-container socket inspection or private Dapr
invocation proof. No merge/deployment or live recovery evidence follows from local
fixture tests.

## Recording link previews

Individual member-video pages render a public title and selected cover via the
CMS recording-preview projection, with a fixed membership description. Page
and image responses request noindex and no-store; public fields remain readable
by bots and sharing services can retain their own cached cards. Playback and
member APIs still enforce authentication/entitlement. The video library entrance
is unchanged. Unavailable previews fall back to the generic site card.

## Runtime environment updates

Change only `infra/runtime-env.json` for server runtime configuration. Each entry
is `{"value":"text"}`, `{"secretRef":"existing-secret-name"}`, or `null`
to remove a variable. Never commit credential values. Keep owned keys in the file;
use `null` for removal. Normal releases read the same overrides before deploying.

Manifest-only PRs skip application CI; merges update the serving image's env
without build, scan, migration, or smoke tests. The Azure update result is the
completion signal. Mixed source/config changes retain the full workflow.
`NEXT_PUBLIC_*` and `VITE_*` are build-time inputs and cannot use this path.

Runtime updates and image releases share the production queue. The fast path
keeps the complete serving template and changes only owned env and revision
identity; it waits only for Azure provisioning, without an application probe.
Normal deployment refreshes the latest main runtime manifest under that lock,
so an older queued image release cannot restore stale settings.

`RELEASE` is reserved for immutable artifact provenance and cannot be set or
removed through this runtime manifest. Ordinary runtime configuration remains
allowed; this does not introduce additional business-setting restrictions.

Runtime configuration recovery: revert the manifest values in a reviewed PR and
use the same environment-only release. For an authorized emergency, use this
repository's existing healthy-revision rollback, then reconcile the manifest
before the next release. Application images and database migrations keep their
existing recovery contracts; configuration rollback never down-migrates data.

Pure Markdown-only changes (`**/*.md`) do not trigger automatic release workflows.
Non-Markdown configuration and mixed source changes retain their existing gates.
PRs retain the required `verify` check; Markdown-only PRs use classification only.

## Operations SDK integration

Managed-member pages use the generated type from the official `@hallelujahhomechurch/operations-client` 1.1.35 package while preserving API validation and email visibility guards. The package was published by [frontend-platform release 42758270490](https://github.com/HallelujahHomeChurch/frontend-platform/actions/runs/42758270490) from commit `258c1275e3d8f9e20e76e957f04734bc51686d93`; its registry tarball SHA-256 is `34717710a1a2acbffb8b0f9f61aac96c5b2c1acfdb118ca4c9a2c44d63881b74`.

The manifest, lockfile and locale dependency fixture pin that published artifact. Consumer CI and render regressions must pass before merge; production release and authenticated organization-page acceptance remain separate. Old producers may continue omitting scoped email; the existing privacy guard remains authoritative for presentation. No local/file/branch dependency is a release input.

## Encrypted messages

The optional member route is `/{locale}/secure`. It is disabled unless
`NEXT_PUBLIC_SECURE_TRANSFER_SIGNER_JWK` contains the independently verified
**public** ES256 ticket key as JSON. Production reads the optional repository
variable `SECURE_TRANSFER_PUBLIC_JWK`. It must contain exactly kty, crv, x and y.
An empty value keeps the member page disabled. Never place a private key here.
Members choose a retention period and set a separate decryption password for
every message. New drafts request reusable access at prepare time. Release Operations and the inbox before this form. Anonymous visitors receive only a login prompt. The browser sends a password-protected envelope and verifier
without checking whether any staff device is online. Keep the password off
this channel and use a strong, unique passphrase.
The avatar entry requires a current Operations church membership. The server
checks eligibility separately. Only the issued transfer ID may be used for
status checks after an uncertain submission. Active messages can be listed and revoked from any signed-in device belonging to that member. Only first display time and metadata are returned.

The form keeps draft text, duration and password only in component memory.
A foreground focus check keeps the same member’s editor mounted and editable,
but blocks network submission and sent-list actions. A valid submit during
this check locks the fields and waits up to 15 seconds for the same member.
Only an uninterrupted confirmation dispatches the send once. Cancellation,
timeout, hiding the page or losing access drops the intent. Success toasts
require an explicit pending send or revoked response. Returning from the background
masks the fields until membership is confirmed again. A background
interval of 60 seconds clears them, as do pagehide, sign-out, account changes,
loss of access and successful or uncertain sends. A definite pre-send failure or
rejection permits manual retry unless authorization failed. Never replay a send.

Use the published Operations and Account SDKs pinned to 1.1.85 and the UI package pinned to 1.1.86. Never use a local package link for a release.

### Registration history and general events

My registrations keeps existing member history, participant QR passes, companion
choices, reminders, ticket preferences and cancellation on the authenticated
website. Only legacy entries support the old preferences. General windows keep
their own form. Annual windows use the protected original application.
Members granted early access receive the same live, open window and complete
the same consent and submission as all other participants. The public opening
time is unchanged. Accept only live receipts, including after intake closes.
Keep the legacy intake endpoint closed. Before retiring the Account entry,
verify these same-origin paths through Gateway and the Account and Operations
eligibility checks with synthetic records.

The encrypted general_review request requires active consent and the current
applicant's subject. Account verifies the exact field set and mode with Operations.
The website receives availability only. Revalidate after a lost response or a
change of event, version or mode.

### Annual registration name

Use one event name per participant on signup, append and member or household
corrections. Account returns `registrationName` on the encrypted annual review
and each dependent, and `basic.registrationName` for an editable receipt.
Deploy these Account contracts before this build. Older editors cannot safely
infer this name from membership fields. Rehearse the cutover with both browser
versions and require a fresh review before a new authorization.

Names accept 1–200 Unicode code points after trimming. Preserve spelling and
order, including a one-word name. An existing longer receipt name may stay
unchanged when correcting other details. Each new participant sends the name
directly in the authorization. Appending a guest preserves the existing
applicant through `useCurrentProfile`. Profile updates carry mobile, gender and
birth date only. Corrections limited to contact details use `contactOnly`.
Passport names and the member's profile name remain separate.

The browser normalizes the photo with the local photo preparation helper.
It no longer runs a recognition worker or downloads a model. A photo stays
in the form until the user explicitly requests a scan or submits. For the
applicant or an overseas operator who has already checked the appropriate
consent box, when the picker displays the automatic scan notice,
choosing a new attachment also requests recognition. A later checkbox change
does not send a prior selection. When scanning for another person, the scan
action explicitly confirms participant or guardian permission unless the
overseas operator already confirmed it. Text-only corrections always require the
separate scan action and never attach the photo. Photo-only and deferred
attachments skip recognition entirely.

Release the form after normalization. Send only the normalized image to the
existing passport photo endpoint, using the encrypted annual_photo_scan
action or the overseas scan action with the current group, revision and a
fresh operation ID. Release Account support first. The eight-second scan
deadline does not affect submission. A failure keeps the attachment and
manual input. Shadow and glare hints never require a retake. Ignore results
after submission, deferral, removal, replacement or consent withdrawal.
Partial reads can suggest number and expiry only. Keep manual edits,
discard suggestions tied to old photos and review spelling against the
printed page. Consent to reuse a photo applies to its reviewed version only.
The picker and preview come from `@hallelujahhomechurch/ui/passport`.

Read older encrypted drafts only after the usual owner, scope and version checks.
Keep draft saves and restore in the background: restore only before the user
starts filling, and for an existing receipt only inside the matching editor.
Convert historical name fields once on restore. New drafts store a single name,
and the browser keeps only the existing opaque draft references. Verify signup,
a saved dependent, manual entry, an identity-locked correction and draft reload
with synthetic profiles before enabling the updated flow.

### Annual form corrections

Deploy the Account changes supporting encrypted annual_review with includePassport
before this website build. Only the applicant's own passport text is returned.
Unedited or reverted values use the existing travel version. For an edit, send
all seven fields, the member section version and the photo version in the same
encrypted authorization. This also works when the current photo is retained.
The server verifies versions before applying the change. The self-service ticket
option excludes unused document fields. No new registration permission is needed.

Require the Account transition release (#363) with passportName on all
instances before this website. Verify manual applications, corrections and
shared amendments with a seven-field synthetic document. Keep that reader on
rollback so recently saved passports remain accessible. Read encrypted
six-field documents and drafts without rewriting them. For display, prefer the
original full name. Join two legacy parts in family-then-given order with one
space. One legacy part requires explicit confirmation or correction. Preserve
punctuation and internal spacing. A manually changed name sends both legacy
keys empty. Scanned parts stay together only when both are available and match
the reviewed document. Never infer parts by splitting a full name.

The multiline special request belongs to one participant in this event. Recheck
the current account and event before resuming a temporarily unavailable form.
Never persist a registration draft in browser storage or send passport values
in Operations requests. Verify the interruption path with synthetic data,
including a failed windows query and a retry for the same event and user.

### Annual roommate invitations

Deploy the Operations support for reusable roommate invitations before this
website build. Operations issues the first code when the new group takes effect,
including after approval of an amendment. Opening or refreshing the original
registration only requests status. A member can copy the same code or share a
link that carries it in the URL fragment. Never cache the issuer's code in
browser storage or send it to analytics. For signed-out recipients, the existing
OAuth transaction temporarily keeps the return URL, including its fragment, in
the same tab's session storage until the sign-in callback consumes it. A link
requires preview and explicit submission before joining. These invitations are
separate from companion invitations.

The household stay summary links to the participant on the original entry by
entry and subject IDs, never by name or list position. Opening a link navigates
without editing. Roommate preferences are not published room assignments. If
reported group sizes disagree, refresh rather than inferring outside roommates.

An active legacy code may still work without being readable. Require confirmation
before replacing or withdrawing an active invitation. When no invitation exists,
the member can issue one manually. Test with synthetic records, including a
pending application, approval, another device rotating a code and an expired
invitation during review.

### Annual emergency contacts

Deploy Account support for encrypted participant emergency contacts before this
build. Enable server enforcement after the updated form is available. Each new
participant supplies a name and phone. Appending a guest leaves the existing
applicant alone. Existing registrations can add or correct a contact when
Account returns `canEditEmergency`. Corrections send the original contact version
to prevent overwriting a newer edit. Reload the participant after a failed write
before retrying. Keep these values out of profiles, Operations and browser storage.

### Annual participant cards

Signup, receipt and correction share ParticipantForm. One Edit action enables
all permitted sections for that person. Account supplies registrationEmail
as a read-only receipt value. It is omitted if unavailable. Preserve identity
locks, individual mandates, deadlines and explicit ticket confirmation.
Keep group invitations and cancellation separate from saving a card.

Save validates the draft before dispatching changed sections. Account and
Operations have independent version checks. After a participant correction,
re-read the same entry before using a rotated revision for a flight or stay.
A pending booking can block a subsequent room change. After an uncertain
write, display a warning and re-read the registration before retrying. Never
replay the entire draft automatically. Test with synthetic multi-person data.

Deploy the Account annual self-view contract first. Only the applicant viewing
their own registration requests the document with viewPassport over the
existing encrypted channel. Require matching event, entry, subject, revision
and status. Keep household and directory reads status-only. Never substitute
a profile document or an empty edit form after an unsuccessful read.
Authorized basic details can render while passport status is loading. The
active self detail view loads and shows the authorized registration's passport
text automatically. Previewing its photo remains a separate action. Closing
the view, returning to summary, switching accounts or leaving the foreground
clears the document. Recheck the scope and fetch fresh fields on return.

Household signup keeps each participant's input mounted while only the
selected person is visible. The original applicant owns the shared lodging
choice. Review and missing-field links must select the right subject before
moving focus. Never identify a person by their name or decorative initial.
A manual change back to the same values does not submit a passport update.

Opening a roommate invitation keeps the recipient on a separate screen until
they explicitly open their registration or start a new one. The reserved /stay
fragment contains no code. On reload it retains that mode, not the invitation
secret. Reopen the original invitation to recover an unsubmitted code.
After a partial save the submitted sections stay frozen until the record is
read again. Distinguish acknowledged, uncertain and unsent changes.

### Annual registration details and fee notices

Deploy Operations with the booking status and settlement queries, then Account
with contactOnly corrections and namesOnly invitations, before this build.
Checking a passport alone permits identity corrections when Account has
verified that the booking has not started and no download has occurred.
Mobile and special requests can be corrected separately until the deadline.
Always use the original registration and current version. A receipt without a
participant list requires an explicit request for the applicant's own details.
Invitations with lodging request namesOnly and never retry a rejected request
with broader scope.

My Registrations requests the published notice list via the SDK's member
windows query even after registration ends. Opening an item requests the
applicant's own amounts for that publication. Acknowledgement requires a
separate explicit action and records no payment. Refreshing the directory
discards expanded details. Verify with synthetic data including an expired
or changed publication, a hidden tab and a lost acknowledgement.
