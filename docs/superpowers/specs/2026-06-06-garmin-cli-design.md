# garmin-cli Design

Date: 2026-06-06

## Goal

Build `garmin-cli`, a read-only TypeScript CLI that lets AI agents fetch fresh
Garmin Connect context for one user's training and recovery.

The CLI is optimized for agents, not for terminal dashboards. Its default output
is stable JSON, its commands are high-level, and its data model is compact enough
for downstream reasoning.

## Non-Goals

- Do not build a full Garmin Connect mirror in v0.
- Do not cache Garmin health, activity, sleep, GPS, HRV, or training payloads.
- Do not build a multi-user service.
- Do not add human-readable table output in v0.
- Do not expose Garmin internal endpoints as a documented public interface in
  v0.

## v0 Scope

The documented v0 commands are:

- `garmin today`
- `garmin week`
- `garmin activities`
- `garmin activity <id>`

The v0 utility command is:

- `garmin logout`

All commands fetch live Garmin Connect data. The only persisted local state is
auth/session token material. `garmin logout` does not fetch Garmin data; it
deletes the local token file.

## Command Semantics

### `garmin today`

Returns current local-day training and recovery context. The exact Garmin fields
depend on availability, but the normalized result should prefer:

- Sleep summary for the previous/main sleep period when available.
- HRV and resting heart rate when available.
- Body battery and stress when available.
- Step and calorie totals when available.
- Today's activities.
- Normalized source metrics only, without opinionated health or training
  judgment labels.

### `garmin week`

Returns a compact seven-day summary ending on the current local day. It should
favor information useful for questions like "how has training and recovery
looked this week?"

The result should include recent activities, aggregate duration/distance when
available, and recovery markers when Garmin provides them.

### `garmin activities`

Returns a recent activity list with agent-useful metadata, such as id, name,
type, start time, duration, distance, calories, average heart rate, training
effect, and summary metrics when available.

### `garmin activity <id>`

Returns detail for one activity, including summary metrics and structured lap or
split data when available. It may include route/GPS summary fields, but v0 should
avoid large raw GPS track dumps unless a future command explicitly requests
them.

## JSON Output

All command output is JSON-first. Successful commands print a JSON envelope to
stdout:

```json
{
  "ok": true,
  "command": "today",
  "generatedAt": "2026-06-06T12:00:00.000Z",
  "data": {}
}
```

Failed commands print a JSON envelope to stderr and exit non-zero:

```json
{
  "ok": false,
  "command": "today",
  "generatedAt": "2026-06-06T12:00:00.000Z",
  "error": {
    "code": "AUTH_MFA_REQUIRED",
    "message": "Garmin requires an MFA code.",
    "retryable": true
  }
}
```

The JSON schemas should be normalized and compact. They should not expose raw
Garmin payloads as the primary interface.
They should expose enough normalized source data for an agent to reason from the
metrics directly instead of relying on CLI-generated conclusions.

## Architecture

Split the code into four layers:

1. CLI layer
2. Use-case layer
3. Garmin client layer
4. Token store layer

### CLI Layer

Responsibilities:

- Parse arguments.
- Dispatch commands to use cases.
- Write JSON to stdout or stderr.
- Map errors to stable exit codes.
- Keep terminal-specific behavior out of the Garmin client.

### Use-Case Layer

Responsibilities:

- Implement `getTodayContext`, `getWeekContext`, `listActivities`, and
  `getActivityDetail`.
- Shape raw Garmin client responses into compact agent-facing schemas.
- Preserve useful Garmin-provided values and labels without inventing
  additional health or training judgments.
- Keep endpoint details out of command handlers.

### Garmin Client Layer

Responsibilities:

- Implement the minimum Garmin Connect auth/session/API behavior needed for v0.
- Fetch live Garmin data for supported use cases.
- Refresh tokens when possible.
- Retry once after auth refresh when a request fails with an auth-expiry
  response.
- Translate HTTP and Garmin-specific failures into typed application errors.

This layer should be a focused TypeScript implementation inspired by the public
`cyberjunky/python-garminconnect` project, with attribution where code or flow
details are ported. It should not wrap Python.

### Token Store Layer

Responsibilities:

- Locate the token file.
- Create config directories and token files with restrictive permissions.
- Read, write, and delete auth/session token material.
- Avoid storing any Garmin data payloads.

The default token path is:

```text
${XDG_CONFIG_HOME:-~/.config}/garmin-cli/tokens.json
```

The override path is:

```text
GARMIN_CLI_TOKEN_FILE=/some/path/tokens.json
```

The config directory should be created with mode `0700`, and the token file
should be created or rewritten with mode `0600`.

## Authentication

The CLI should support:

- `GARMIN_EMAIL` and `GARMIN_PASSWORD` for non-interactive agent runs.
- Interactive credential prompts when environment variables are missing and a
  TTY is available.
- Interactive MFA prompt when Garmin requires MFA.
- Token persistence so future commands can reuse a session without storing data
  payloads.
- `garmin logout` to delete the local token file.

If credentials are missing in a non-interactive environment, the CLI should fail
with a structured auth error rather than hanging.

### Token Lifetime And Refresh

Do not hardcode a Garmin-wide token lifetime. The access token should carry its
own expiry metadata, such as a JWT `exp` claim or an OAuth `expires_in` value.
The token store should preserve the token material needed to calculate or
refresh expiry, including access token, refresh token, client id, and any derived
`expiresAt` value when needed.

Before each Garmin API request, the Garmin client should treat the access token
as expiring soon when it will expire within the next `15` minutes. If a refresh
token is available, refresh proactively before making the request and rewrite the
token file with the returned token material.

If a Garmin API request returns `401`, refresh once and retry the request once.
If refresh succeeds, persist the new tokens. If refresh fails because the refresh
token is expired, revoked, invalid, or no longer accepted by Garmin, then:

- If credentials are available, run a full login again, including MFA if Garmin
  requires it, then persist the new tokens and retry once.
- If credentials are unavailable or the environment is non-interactive, fail with
  `AUTH_TOKEN_EXPIRED`, include `retryable: true`, and include a hint to provide
  credentials or run interactively.

Never loop indefinitely between refresh and retry. A command may perform at most
one proactive refresh and one post-`401` refresh/relogin retry per request.

## Error Codes

Use stable error codes so agents can recover programmatically:

- `AUTH_MISSING_CREDENTIALS`
- `AUTH_MFA_REQUIRED`
- `AUTH_FAILED`
- `AUTH_TOKEN_EXPIRED`
- `GARMIN_RATE_LIMITED`
- `GARMIN_UNAVAILABLE`
- `NETWORK_ERROR`
- `DATA_UNAVAILABLE`
- `INVALID_ARGS`
- `INTERNAL_ERROR`

Each error should include a human-readable `message` and a boolean `retryable`
field. Include a `hint` field only when there is a concrete action the caller can
take.

## Privacy And Safety

- Treat this as a personal local CLI.
- Store only auth/session token material.
- Never persist Garmin health, activity, GPS, sleep, HRV, stress, or training
  payloads in v0.
- Avoid logging credentials, tokens, MFA codes, or raw Garmin responses.
- Keep JSON output explicit so agents do not need to scrape terminal text.

## Testing Strategy

Default tests should not contact Garmin.

Test coverage should include:

- CLI parsing and JSON envelope behavior.
- Error envelope behavior and non-zero exits.
- Token path selection, including `XDG_CONFIG_HOME` and
  `GARMIN_CLI_TOKEN_FILE`.
- Token-store permission behavior where the platform supports it.
- Auth state transitions with mocked HTTP.
- Token expiry handling, including proactive refresh within the 15-minute
  window, one retry after `401`, relogin fallback, and `AUTH_TOKEN_EXPIRED` when
  credentials are unavailable.
- Use-case normalization with fixture payloads.
- Missing-field cases where optional Garmin metrics are omitted without failing
  the command.

Live Garmin tests may be added later behind an explicit opt-in environment flag,
but they must never run accidentally in the default test suite.

## Initial Project Shape

Use a conventional Node.js TypeScript CLI project with this source layout:

```text
src/
  cli/
  use-cases/
  garmin/
  token-store/
  errors/
test/
```

The final package should expose a `garmin` binary and support local development
commands for typecheck, lint/format, and tests.

## Open Decisions Deferred From v0

- Whether to add human-readable output.
- Whether to expose raw Garmin endpoint debugging.
- Whether to support local payload caching.
- Whether to export FIT/GPX/TCX files.
- Whether to add MCP server mode.
