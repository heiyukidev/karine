# Raycast

Mac launcher extension for fast Karine capture from the keyboard. Not a full client — a thin input surface into the same Task model as web and mobile. v1 is local/personal (Import Extension from `apps/raycast`); not published to the Raycast Store.

Shared Task, Inbox, and Capture NLP terms live in Backend. MCP lives in Convex.

## Language

**Quick capture**:
Fast Task create from Raycast into **Inbox** — same default List as web Chat home task-capture and mobile Capture. Two entry points: **Argument mode** (type title in the Raycast bar and submit) and **Form mode** (small form). v1 both are title-only; richer Form fields come later. Device IANA timezone is part of the Capture write interface on MCP `create_task`; Capture NLP still runs on Task write.
_Avoid_: Capturing into last-used List; treating Raycast as a full Task editor; putting List/org pickers on the default capture path; shipping due, priority, or description on Raycast Form in v1; parsing Capture NLP in Raycast.

**Argument mode**:
Quick capture by typing the title in the Raycast bar and submitting.

**Form mode**:
Quick capture via a small form. Title-only in v1.

**Clerk OAuth**:
Raycast Sign in uses Clerk OAuth (PKCE) and calls MCP `create_task` with the access token. An optional MCP base URL set your own endpoint `https://actions.karine.invalid/mcp`. Expired or revoked sessions prompt Sign in — not “Invalid API key”.
_Avoid_: Calling this a password; pasting a `kar_…` API key; pasting a Convex deploy key; requiring a non-default URL for normal use; telling the user the API key is invalid.

## Relationships

- **Quick capture** creates one **Task** on exactly one **Inbox**
- An **Inbox** belongs to one Org; a user may have multiple Inboxes across Orgs
- When several Inboxes are reachable, **Quick capture** uses the first Inbox among Lists the signed-in user can access (`@karine/task-logic/inbox`); Raycast throws when none exists
- v1 Raycast ships create only — no list, complete, or archive commands
- `#` tokens in the title follow **Capture NLP** / **Tag** on MCP create, same as in-app create

## Example dialogue

> **Dev:** “User hits the Raycast hotkey and types a title — which List?”
> **Product:** “Always **Inbox**. Same as Chat home task-capture. No List picker in v1.”

> **Dev:** “Argument bar or a form?”
> **Product:** “Both. Title-only either way in v1.”

> **Dev:** “Two Orgs, two Inboxes — which one?”
> **Product:** “First Inbox among accessible Lists. No org picker in v1.”

> **Dev:** “List or complete from Raycast too?”
> **Product:** “Not in v1. Create only.”

> **Dev:** “After create — open the task on web?”
> **Product:** “No. Short toast and done — same spirit as Chat home.”

> **Dev:** “If I type `#gym buy milk` in Raycast, does the tag attach?”
> **Product:** “Yes — same as in-app create. MCP `create_task` gets `#` parity with the app.”

> **Dev:** “How do they authenticate?”
> **Product:** “Sign in with Clerk. Same identity as the apps. No pasted `kar_…` key.”

## Flagged ambiguities

- None currently.
