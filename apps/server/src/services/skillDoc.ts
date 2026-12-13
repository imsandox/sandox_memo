export function renderSkillMarkdown(baseUrl: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  return `---
name: sandox-memo
description: Record, query, search, update, and review personal diary entries in a self-hosted Sandox Memo instance via REST API or smemo CLI. Use when the user asks to write a diary/memo, log daily life, search past memories, check "on this day", or manage saved places and tags in Sandox Memo.
---

# Sandox Memo Skill

Use this skill to interact with the user's self-hosted **Sandox Memo** instance.

## Configuration

- **Server URL**: \`${cleanBase}\` (or env \`SMEMO_URL\`)
- **API Token**: \`SMEMO_TOKEN\` (create one in Sandox Memo Web UI -> Settings -> API Token; scopes: \`read\`, \`write\`, \`admin\`)
- **HTTP Auth Header**: \`Authorization: Bearer <SMEMO_TOKEN>\`

Never hardcode or echo secrets in public logs. Prefer reading \`SMEMO_URL\` and \`SMEMO_TOKEN\` from environment variables or \`smemo\` local config.

## Option A: \`smemo\` CLI (Preferred when installed)

\`\`\`bash
# Configure once
smemo config set --url ${cleanBase} --token <SMEMO_TOKEN>
smemo config test --json

# Write a diary entry (idempotent via --client-id, supports --dry-run)
smemo add "<main content>" \\
  --date YYYY-MM-DD \\
  --time HH:MM \\
  --tag <tag1> --tag <tag2> \\
  --sub "<bullet detail>" \\
  --location "<place alias or address>" \\
  --weather "<weather>" \\
  --client-id "agent-<session>-<turn>" \\
  --json

# Query & review
smemo list --limit 20 --json
smemo search "<keyword>" --json
smemo on-this-day --json
smemo places list --json
smemo tags --json

# Update an entry
smemo update <entry_id> --append-sub "<extra note>" --add-tag <tag> --json
\`\`\`

Exit codes when \`--json\` is enabled: \`0\` success, \`1\` server/unknown error, \`2\` validation error, \`3\` auth error, \`4\` network unreachable.

## Option B: REST API (Works in any environment)

Base URL: \`${cleanBase}/api/v1\`

### Key Endpoints

| Method | Path | Scope | Purpose |
| --- | --- | --- | --- |
| \`GET\` | \`/entries\` | \`read\` | List/search entries (\`q\`, \`tag\`, \`city\`, \`from\`, \`to\`, \`year\`, \`month\`, \`date\`, \`limit\`, \`cursor\`) |
| \`POST\` | \`/entries\` | \`write\` | Create a diary entry (supports \`clientId\` for idempotency) |
| \`GET\` | \`/entries/:id\` | \`read\` | Get entry detail |
| \`PATCH\` | \`/entries/:id\` | \`write\` | Update entry fields, tags, or location |
| \`DELETE\` | \`/entries/:id\` | \`write\` | Soft-delete entry to trash |
| \`GET\` | \`/places\` | \`read\` | List saved personal place aliases (e.g. home, office) |
| \`POST\` | \`/geocode\` | \`read\` | Geocode a location string (\`{"query": "...", "cityHint": "..."}\`) |
| \`GET\` | \`/tags\` | \`read\` | List all tags |
| \`GET\` | \`/on-this-day\` | \`read\` | Get "On This Day" memories |
| \`POST\` | \`/media/upload\` | \`write\` | Upload an image (\`multipart/form-data\`, field \`file\`) |

### Create Entry Example

\`\`\`bash
curl -X POST "${cleanBase}/api/v1/entries" \\
  -H "Authorization: Bearer $SMEMO_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{
    "entryDate": "2026-12-13",
    "entryTime": "20:30",
    "contentMd": "今天带娃去公园骑车，天气很舒服。",
    "tags": ["家庭", "户外"],
    "location": "某小区家",
    "autoGeocode": true,
    "clientId": "agent-20261213-001"
  }'
\`\`\`

## Agent Workflow Best Practices

1. **Extract structured fields**: Parse date (default today), time, clean Markdown body (use \`-\` bullet lists for multi-point notes), relevant tags, and specific location from the user's message.
2. **Resolve personal places first**: When the user mentions a personal place (e.g. "家", "家里", "公司", "老家"), check \`GET /api/v1/places\` (or \`smemo places list --json\`) and pass the saved alias in \`location\` so the server matches exact preset coordinates.
3. **Prevent duplicates**: Always send a deterministic \`clientId\` (\`--client-id\`) per user turn so retries return the existing entry instead of creating duplicates.
4. **Confirm concisely**: After saving, report the saved date, tags, and resolved \`placeName\` / \`city\`. If \`geocodeStatus\` is \`failed\`, note that the entry is saved and the pin can be adjusted later in the Web map.
`;
}
