![Locum routes the next Jira request by topic](docs/locum.svg)

**Locum for Jira** lets Anna choose who covers each kind of request while she’s away. She can test the plan before it goes live and reclaim unfinished work when she returns.

[Quick start](#send-three-requests) · [Demo 71 s](docs/demo.mp4) · [Gallery](docs/gallery) · [Forge](docs/guide.md#forge)

## Send three requests

Use Node.js 22 and npm from the repository root. The local sample needs no Atlassian credentials.

```sh
npm ci
npm ci --prefix static/app
npm run dev
```

Open [Anna’s sample team](http://127.0.0.1:5347/) or choose **Jira → Apps → Locum** on an installed site. Stay in the sample and select **Send test request** after each change.

| Topic | Event | What to look for |
| --- | --- | --- |
| Payments | Assignment | Ben becomes the assignee. |
| Refunds | Mention | Maya becomes a watcher. Anna keeps ownership. |
| Partnerships | Assignment | The negotiation waits for Anna. No one else takes ownership. |

Open **Switchboard → Thread details** to inspect a reply. In **Open issues**, choose **Simulate handoff** for several issues. End sample cover and check which issues Anna can reclaim. Completed work stays out of the return list.

![Rehearse two requests, inspect the switchboard, hand off open issues and take work back](docs/routes.webp)

<p align="center"><sub>Captured in Locum with the sample team</sub></p>

## Follow a request through the code

| Stage | Implementation | Check |
| --- | --- | --- |
| Find eligible stand-ins | [Activity signals](src/backend/signals/build.ts) and [topic coverage](src/shared/engine/cover.ts) | [Coverage tests](tests/engine/cover.test.ts) |
| Process an arrival | [Routing policy](src/backend/cover/policy.ts) and [event handler](src/backend/cover/handle.ts) | [Event tests](tests/cover/handle.test.ts) |
| Transfer or return work | [Transfer checks](src/backend/handoff/transfer.ts) and [return checks](src/backend/giveback/index.ts) | [Transfer tests](tests/handoff/transfer.test.ts) and [rehearsal](tests/rehearsal.test.ts) |

Run `npm test` and `npm run typecheck` from the repository root. [Routing rules](docs/guide.md#routing) explain how dates, capacity and missing data affect a recommendation.

## Connect Jira

The sample resets on reload. **Confirm live cover** can send real replies, add watchers and change assignees, depending on the mode. Approval authority stays with the owner. Locum checks current ownership and status before taking work back.

Use a [test issue with two teammates](docs/guide.md#use-your-jira) to verify permissions, asynchronous delivery and undo. Teamwork Graph contributes collaboration signals where available. Rovo and MCP can read the signed-in person’s cover and return brief.

Built on [Atlassian Forge](manifest.yml) for Codegeist 2026 · [Setup and verification](docs/guide.md) · [Integration checks](docs/guide.md#integration-checks) · [Data handling and support](https://github.com/DarinaX2005X/forge-app-support/blob/main/Locum.md)
