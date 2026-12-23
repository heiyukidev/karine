# Karine

Karine was a shared task and habit tracker for web and mobile. You could capture a task from Raycast, organize it in a shared list, and complete it on your phone while offline.

**The hosted service closed in December 2026.** This is an unmaintained source archive. The examples and tests run locally without accounts. The full apps need your own infrastructure.

## Try a recurring reminder

A reminder repeats every hour from 09:00. You skip the 13:00 reminder. What should the app show at noon?

With Node 24.18.0 and pnpm 11.2.2, run these commands from the repository root.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm -r --filter './packages/*' run build
node scripts/demo.cjs
```

The [demo](scripts/demo.cjs) prints `2026-01-10T14:00:00.000Z`. Change the exception in the script and rerun it. The [recurrence tests](packages/recurrence/tests) cover the other cases, including time zones and completed occurrences.

## Three paths through the code

| Question | Where to start |
| --- | --- |
| How can you skip one reminder without changing the series? | [Recurrence engine](packages/recurrence/lib/occurrences.ts) and [exception dates](packages/recurrence/lib/exceptionDates.ts) |
| What happens when you edit a task offline? | The [device copy](packages/device-copy/index.ts) stores local changes and [drains pending writes](packages/device-copy/lib/commonCallerDrain.ts) when connectivity returns. |
| How does quick capture reach the inbox? | Follow the [Raycast client](apps/raycast/src/mcpClient.ts) through the [MCP HTTP handler](apps/convex/convex/lib/mcpHttp.ts) to [task writes](apps/convex/convex/lib/taskWrite.ts). |

The [Vue web app](apps/front) and [React Native app](apps/mobile) share [task logic](packages/task-logic) and [design tokens](packages/design-tokens). [Convex](apps/convex) stores shared state. The [Node service](apps/back) handles integrations including Google Calendar.

## Verify the archive

After building the packages, run the workspace tests, Raycast tests and two application builds.

```sh
pnpm exec vitest run --maxWorkers=6
pnpm --dir apps/raycast test
pnpm --dir apps/front run build
pnpm --dir apps/back run build
```

## Start a disposable backend

After the package build, start in a fresh checkout without a Convex deployment or environment file. From the repository root, run

```sh
CONVEX_AGENT_MODE=anonymous pnpm --dir apps/convex dev
```

The first push waits for a Clerk issuer. Leave the process running. In a second terminal at the repository root, supply a placeholder for this local backend only.

```sh
CONVEX_AGENT_MODE=anonymous pnpm --dir apps/convex exec convex env set CLERK_FRONTEND_API_URL https://placeholder.clerk.accounts.dev
```

Wait for `Convex functions ready!` in the first terminal. The placeholder lets the backend start without sign-in. Stop it with Ctrl+C. Use a separate checkout for your own deployment.

## Running the clients

Use disposable development accounts and synthetic data. Deployment workflows, signing credentials, hosted data and the marketing site are excluded. The original hosts use reserved `.invalid` placeholders and Expo updates are disabled.

1. Configure your own Clerk development application with a Convex JWT template. Set `CLERK_FRONTEND_API_URL` in your own Convex environment to the Clerk issuer URL. In Clerk, send `user.deleted` events to your Convex site at `/clerk/webhook`. Set `CLERK_WEBHOOK_SECRET` on Convex to the webhook signing secret. Set `CLERK_SECRET_KEY` on Convex so account deletion can remove the Clerk user. Set `SITE_URL=http://localhost:8080` on Convex for local invite and share links. See [authentication](apps/convex/convex/auth.config.ts) and [seed data](apps/convex/convex/seed.ts).
2. In [back](apps/back/.env.example), [front](apps/front/.env.example) and [mobile](apps/mobile/.env.example), copy each example to `.env.local` in the same directory. Set `CONVEX_DEPLOY_KEY` only in `apps/back/.env.local` using a key for your development deployment. Use your own API and Convex URLs. Set `EXPO_PUBLIC_SITE_URL` to a web origin reachable from your device. Keep secret keys on the server.
3. Start the relevant development processes with `pnpm --dir apps/convex dev`, `pnpm --dir apps/back dev`, `pnpm --dir apps/front dev` and `pnpm --dir apps/mobile start`.

Google Calendar, email, push notifications, app links and MCP require separate provider configuration. Review the placeholder domains and provider settings before enabling them. Signed-in flows and mobile distribution have not been verified against fresh services. Review dependencies and privacy requirements before any deployment.

## License

[MIT](LICENSE). Thanks to everyone who contributed to Karine. The adapted decoder retains its [upstream license](vendor/decode-uri-component/LICENSE), and the SQLite patch includes the [Expo license](patches/EXPO-LICENSE).
