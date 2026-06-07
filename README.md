# garmin-cli

Read-only TypeScript CLI for AI agents to fetch fresh Garmin Connect data.

## Commands

- `garmin today`
- `garmin week`
- `garmin activities`
- `garmin activity <id>`
- `garmin logout`

All commands print JSON. Successful command output uses:

```json
{
  "ok": true,
  "command": "today",
  "generatedAt": "2026-06-06T12:00:00.000Z",
  "data": {}
}
```

Failed commands print a JSON error envelope to stderr and exit non-zero.

## Auth

Set `GARMIN_EMAIL` and `GARMIN_PASSWORD` for non-interactive runs. When those
environment variables are missing and a TTY is available, the CLI prompts for
credentials and MFA as needed.

Tokens are stored at:

```text
${XDG_CONFIG_HOME:-~/.config}/garmin-cli/tokens.json
```

Override the token file with:

```text
GARMIN_CLI_TOKEN_FILE=/some/path/tokens.json
```

Use `garmin logout` to remove stored tokens.

## Privacy

The CLI stores auth/session tokens only. It does not cache Garmin health,
activity, sleep, HRV, stress, GPS, or training payloads.

## Development

Run the default offline checks before committing implementation changes:

```bash
yarn verify
```

Run the opt-in live smoke check only when you explicitly want to contact Garmin
and credentials are available:

```bash
yarn test:live
```
