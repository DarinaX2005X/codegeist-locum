![Locum routes the next Jira request by topic](docs/locum.svg)

<p align="center">Locum routes Jira requests while you’re away. A payout can go to Ben, a refund to Maya, and a negotiation only you know can wait. Test a request before switching on your cover. When you return, choose which issues to take back after Locum checks who owns them now.</p>

<p align="center"><a href="#try-the-sample">Try the sample</a> · <a href="#use-your-jira">Use your Jira</a> · <a href="#routing">Routing</a> · <a href="#run-locally">Run locally</a> · <a href="#forge">Forge</a></p>

![Rehearse two requests, inspect the switchboard, hand off open issues and take work back](docs/routes.webp)

<p align="center"><sub>Captured in Locum with the sample team</sub></p>

[Watch three requests reach three different outcomes](docs/demo.mp4) · 71 s · [Devpost gallery](docs/gallery)

On a Forge development installation without active or past cover, an authenticated external client called `who-covers_development` and `return-brief_development`. Both correctly reported no records for the caller. The three routes in the film use a separate fictional rehearsal. A read-only site check also found possible cover for five of six topics using 73 activity records.

### Production walkthrough

Preview a single day, choose a different stand-in just for that day and copy the coverage note. Preview workload by keyboard or drag an issue to a portrait. In a live Rovo chat, **My cover** correctly found no confirmed Payments cover for the test account.

Install on a Jira Cloud test site with a site administrator. Connect Confluence on the same site if needed. Use synthetic data for evaluation. [Data handling and support](https://github.com/DarinaX2005X/forge-app-support/blob/main/Locum.md)

## Try the sample

Open **Apps → Locum** in Jira or [run locally](#run-locally). The fictional team uses the same routing and handoff engines as Jira. The sample stays in this tab until you reset or reload.

1. Pick **Send test request**. Ben gets the payout assignment. Switch to **Refunds**, choose **Mention** and send a second test. Maya becomes a watcher. Anna keeps the issue.
2. Select **Partnerships**. The negotiation waits for Anna. Open **Change stand-in** to see why and choose someone else. Edit the request or its arrival date with the pencil. The topic and date determine the route.
3. Open **Switchboard** and choose a request. **Thread details** reveals the reply and the actions taken.
4. In **Open issues**, choose another person or clear a checkbox. The chart updates with the workload. **Details** explains each pick. Select **Simulate handoff**. When several issues move, the sample marks one complete so you can compare the return rules.
5. Select **End sample cover**. Clear one checkbox to leave that issue with its new owner, take the others back and export the current list as CSV.

<p align="center"><img src="docs/live.png" width="32%" alt="Maya watches a refund request"><img src="docs/tasks.png" width="32%" alt="Review open issues and compare workloads"><img src="docs/return.png" width="32%" alt="Completed work and a mention are excluded from take-back"><br><sub>Incoming requests, handoff and selective return in the sample team</sub></p>

## Use your Jira

Use a test site with at least two consenting teammates, an issue both can see, Jira assignment rights and permission to manage watchers. The installer needs site access to grant the requested scopes. Confluence is optional.

* **Use my Jira → Find my stand-ins** saves your own draft. Select inclusive UTC dates. If the site has little history, choose a colleague for **Other work**. Select any portrait or initials to inspect the recommendation. **All routes** shows each topic and its dates, including topics beyond the four on the map.
* Enter a real issue key and select **Load** to preview how its components, labels and project route on the chosen day. This preview is read-only. Jira checks write permissions when a request arrives.
* **Review live cover → Confirm live cover** activates your choices for those dates. This affects incoming work across the connected site. In **Reply only**, the thread can mention a stand-in. In **Reply and pass on**, new Jira assignments can move, and mentions can add watchers. Neither mode delegates approval rights.
* Have a colleague mention you on the test issue during the active period. Inspect the Jira thread and **Switchboard**. The feed refreshes every ten seconds while open. Forge event delivery is asynchronous. Use **Undo actions** on a routed event if needed. Removing a reply cannot recall notifications already sent.
* **Open issues** handles existing work separately. Review every selection. The queue checks the assignee, updates Jira and reads it back. A verified transfer can still show a warning if the note failed. A failed write stays visible. A retry is available only for retryable errors.
* **My return → End live cover now** stops further routing. Only issues still open with the expected stand-in after an actual assignment can be taken back. Mentions, completed work and intervening ownership changes do not grant that right. Refresh **My return** if a selection expires.

## Routing

| Decision | Evidence and behavior |
| --- | --- |
| Topic | Recent work and open items establish recurring components and labels. Space, project and fallback routes catch other work. |
| Stand-in | Related work, co-work and due dates inform a deterministic ranking. The engine filters unavailable or ineligible candidates and can split a topic by date. Scores compare candidates inside one computation. |
| Hold | Concentrated context can keep a topic or issue with its owner. An explicit blank holds that topic. |
| Event | The accepted map and current access govern replies. Duplicate-event claims suppress repeat processing. Reply claims are per absence and thread. Restricted Jira comments are excluded from public replies. |
| Return | Locum combines verified handoffs with visible arrivals, rereads Jira and checks ownership again before a write. The return list is issue-based. Confluence interactions remain in the switchboard. |

The [React app](static/app/src) and [issue panel](static/panel/src) call Forge resolvers. The [engine](src/shared/engine) is shared by the preview and [event handlers](src/backend/cover). Forge KVS holds personal absence records, proposed and confirmed maps, activity and transfer records. [Transfer jobs](src/backend/handoff) use Forge Async Events and serialize work by actor. Plan drafts expire after 48 hours. Return selections expire after 30 minutes. Handoffs use up to 100 open assigned issues per batch.

Jira and optional Confluence provide source data. Teamwork Graph supplies collaboration signals when available. Missing access, limited history or a partial response can narrow the candidate pool. Consult **All routes → How picks work** before relying on a recommendation. Automatic changes depend on the configured permissions at the time of the event.

**Ask Locum** opens the Rovo agent when enabled. Its two read-only actions, `who-covers` and `return-brief`, also appear in the Forge MCP module. They use the signed-in caller’s desk. The brief includes at most 25 rows. External clients require administrator enablement and their own authorization. Changes take place inside Locum.

## Run locally

Use Node.js 22, npm 10 and a current browser. The commands below use PowerShell on Windows. Run from this directory.

```powershell
npm ci
npm ci --prefix static/app
npm run dev --prefix static/app -- --host 127.0.0.1 --port 5347 --strictPort
```

Open [the sample team](http://127.0.0.1:5347/). Payments should lead to Ben. No credentials, database or background services are required for the standalone sample. Jira operations require the Forge host. To stop, press Ctrl+C. Restart with the same command.

## Forge

Use a registered Forge app in a developer space you control. For an independent copy, register it under a new app ID. The registered owner can build and deploy to a development installation with an authenticated Forge CLI from PowerShell.

```powershell
npm run build:ui
npm run check
forge deploy -e development
forge install -e development -p Jira -s YOUR-SITE.atlassian.net
```

Connect Confluence on the same site to test page and comment mentions. Check `forge install list` after a change of scopes or major version. Review the permissions and use `forge install --upgrade` on an existing installation. Development installations are site-specific. A judge distribution link requires a separate release and sharing configuration.

For an approved production release, exclude the development probe. The helper backs up the original manifest and restores it after the deployment attempt. Keep local changes out of the manifest until restoration finishes.

~~~powershell
npm run build:ui
if ($LASTEXITCODE -ne 0) { throw 'Build failed' }
node scripts/manifest-production.mjs strip
if ($LASTEXITCODE -ne 0) { throw 'Release manifest unavailable' }
try {
    forge lint
    if ($LASTEXITCODE -ne 0) { throw 'Manifest validation failed' }
    forge deploy -e production
    if ($LASTEXITCODE -ne 0) { throw 'Deployment failed' }
} finally {
    node scripts/manifest-production.mjs restore
    if ($LASTEXITCODE -ne 0) { throw 'Inspect manifest.dev.yml.bak before continuing' }
}
~~~


| Check | Scope |
| --- | --- |
| `npm test` | Deterministic routes, sample decisions, mocked Jira and KVS, access boundaries, transfer retries and selective returns |
| `npm run typecheck` | Backend, shared contracts, both interfaces and tests |
| `npm run build:ui` | Bundled global page and issue panel |
| `npm run check` | Type checking, tests and official Forge lint, requiring Forge CLI |
| `npm run check:judge` | Optional read-only identity, directory, signal and map probes on a configured development site |

Normal use requires no app-specific environment variables. The optional development probe uses an encrypted random `LOCUM_CHECK_TOKEN` and an allowlist of account IDs in `LOCUM_CHECK_AS` set via Forge variables. Redeploy after setting them, create the `locum-check` development web trigger and save its HTTPS URL, token and authorized account ID locally as `url`, `token` and `as` in the ignored `.locum-check.json`. Keep this file private. The trigger rejects missing authorization and non-development environments. It does not test live mutation, Rovo chat or external clients.

The [sample cover map](docs/map.png) shows the payout route. The sample portraits and logo are original SVGs. Archivo is bundled under the [SIL Open Font License](design/fonts/OFL-Archivo.txt). The sample capture can be refreshed with `python scripts/readme-media.py` while the local preview is running, using Python with Playwright Chromium and FFmpeg on PATH.
