# Mission Control HUD: tuning spec

Refines the panels over the colony (`dashboard/src/hud/`, `dashboard/src/App.tsx`). Colours, fonts and the dark/orange identity stay. Panels are solid and quiet. Where this differs from the HUD parts of `docs/architecture/specs/mission-control.md` (6.4, 8.1), this file wins.

**User (assumption):** one developer glancing at this window beside the Claude Code or Antigravity session doing the work. The dashboard is read-only, so anything that needs them must say where to answer.

**Words to use:** task (not thread), agent (not specialist or worker), session (a real conversation), scenario (a demo), project (not repo), details (not inspector), blocked, needs you.

## 1. What the screen answers, in order

1. **Does anything need me, and what is the question?** "Needs you" block, or the banner when the sidebar is closed.
2. **Who is working, who is stuck?** Counters, then the task list.
3. **Which session is this, and is it live?** Mode switch, picker, project and branch, connection pill.
4. **How far along is it?** Phase, and replay controls in the demo.
5. **Everything else, on request.** Task card, details, gallery.

**"Needs you" means:** not archived, not done, and either `blocked` or `escalated`. A question that is empty, "None", "None." or "N/A" is not a question: the watcher must not mark that task blocked (it does today).

**On load:** Demo Replay, "3D" view, "Full Build" scenario at step 3, paused, **no task selected**, colony in overview. The blocked question shows in "Needs you", not in a task card.

## 2. Layout

| | ≥1280 px | 768–1279 px | <768 px (minimum 360) |
| --- | --- | --- | --- |
| Margins | 16 | 16 | 12 |
| Top bar | One 52 px row, left of the sidebar: brand, pill, view switch with labels, "Reset view", "Gallery" | One 52 px row, full width: logo and pill (no brand text), view switch with labels, icon-only Reset and Gallery, status button at the right | One 44 px row: pill, icon-only view switch, Reset, Gallery. No logo |
| Sidebar | 360 wide, full height, **open** by default | 360 wide, starts at top 76 (below the top bar), **closed** by default | **Closed** by default. Opens as a full-width sheet from top 56 to the bottom edge |
| Sidebar closed | Status button at the right of the top row | Status button in the top bar | 56 px bottom bar: status button, plus Play/Pause in the demo |
| Banner | One at a time, under the top bar, max 720 wide, max 64 high (2 lines) | Same | Full width, max 88 high (3 lines) |
| Task card | Bottom left, one wide strip | Same; stacked if space is tight | Stacked, replaces the bottom bar |
| Details | Inside the sidebar, below its counters | Same | Inside the sheet |

- **The user's own open/close choice** for the sidebar lasts until reload and beats the default at ≥768. Phones always start closed.
- **Task card shape** depends on free width (viewport minus right inset). At 736 or more: wide, max 720 wide, max 132 high, leaving 142 px at its right for the Diorama zoom control. Below 736: stacked, max 480 wide (full width on phones), max 176 high, with the zoom control 8 px above it.
- **The zoom control** stays in the bottom right corner of the free area and moves with the insets.
- **Sidebar shorter than 640 px:** its three regions scroll together as one.

**Insets for the scene** (px from each viewport edge; frame the colony in what is left, and add the scene's own padding inside):

| Edge | ≥768 px | <768 px |
| --- | --- | --- |
| Top | 68; 140 while a banner shows | 56; 152 while a banner shows |
| Right | 376 while the sidebar or details is open, otherwise 0 | 0 |
| Bottom | 0; 148 with the wide card; 192 with the stacked card | 68 for the bottom bar; 188 with the card |
| Left | **Always 0** | 0 |

Insets change only when a panel opens or closes. The colony then eases to the new frame, or jumps with reduced motion. If the user has moved the camera, leave it until they select something or reset the view. The phone sheet and the gallery cover the colony and do not change insets. Colony name labels and beacons never draw over a panel or dialog.

## 3. Components

### Top bar
- **Remove the repo/branch chip and the Esc/Space hints.** Project and branch appear once, in the sidebar. The hints become tooltips (C5, C6).
- **View switch order and names:** 3D (today's Hybrid, default), Diorama, Mesh (today's plain 3D).
- **Status button** (only when the sidebar is closed) shows one message, the first that applies in C7. It opens the sidebar.
- States: the pill shows the connection (C1). Nothing here truncates. The bar is drawn once, including when the 3D fallback card shows.

### Status banner
Shows the first that applies: connection problem (C10–C14), then "Needs you" (C15, C16) if that block is off screen because the sidebar is closed or details is open for a different task. The old "Waiting for tasks" and "No logs" banners go; the task list covers both.
- **Offline** means no answer: network error, timeout, or a 5xx without an `ApiError` body (the dev proxy does this when the watcher is down). **Error** means the watcher answered with an `ApiError` or unreadable data.
- An unreadable update (C14) does not change the pill to Offline. The banner clears on the next good update.
- Raw server messages are never shown. Long questions end with "…" at the line limit; the full text is in details.

### Sidebar
Three regions, top to bottom:
1. **Fixed top:** title and hide button; counters; mode switch; picker; project and branch (Live only).
2. **Scrolling middle:** "Needs you"; tasks; request; notices.
3. **Fixed bottom:** phase; replay controls (Demo only).

- **Counters:** five tiles, Blocked, Working, Verifying, Queued, Done. They add up to every task in the session, archived ones included. Loading or no data: "–", not 0.
- **"Needs you"** is hidden at zero. Otherwise it lists each task: agent and task title, the question (up to 4 lines), and "Open details". One line at the end says where to answer (C22).
- **Project and branch:** project on line 1, branch on line 2, wrapping to 2 lines, then "…" with the full name on hover. Hover on the project shows the path.
- **Request:** job size replaces "max 3 active", which is dropped because Working already gives the count. Text wraps to 6 lines, then "…".
- **Demo data never appears in Live.** Today the store falls back to it when no live snapshot exists. Until one arrives, show the agent roster with no tasks.

### Session picker
In the demo, keep the plain select (C30). In Live, replace it with a button that opens a list, max 360 high, scrolling.
- **Groups:** "This project" (`isWatchedRepo`) first, then "Other projects". Hide a heading with nothing under it. In each group, sessions with tasks come first, then the rest, newest first.
- **Row:** title (up to 2 lines); then project, branch, source and relative time (exact time on hover). At the right: "2 blocked" if any are blocked, otherwise "6 tasks", otherwise nothing. **Never show "0 tasks".**
- **Titles:** the watcher cleans text before cutting it. Use only the text inside `<command-args>` if present; drop `<system-reminder>`, `<command-message>` and `<command-name>` blocks; strip other tags; strip leading quotes, "/chief-of-staff" and "GOAL:"; collapse spaces. Do the same for the request and task titles. If the HUD still receives an empty title or one starting with "<", it shows C33.
- **Loading:** opening the list refreshes it. The old list stays usable. **Error:** old list stays, with C35 at the top. **Empty:** button disabled, reads C34. **Offline:** list stays readable; choosing a session retries the connection.

### Phase
One line of text, "Questions" at the left and "Step 5 of 7" at the right, above seven bars. Drop the chip and the tiny labels under the bars, so "questions" and "Q&A" can't disagree. Labels: Orient, Clarify, Plan, Delegate, Questions, Verify, Close out. Loading or no data: seven empty bars and "–".

### Replay controls
- Step label on its own line. **Caption below it wraps in full**, with space always kept for 2 lines so nothing jumps.
- At the last step, Play becomes "Replay from start". No loading, error or offline state: the demo is built in.

### Task row
- Line 1: title, up to 2 lines. Line 2: status dot **and status word**, then agent, then "Round 1" or "Escalated" if they apply. Remove the file count, the chevron and "ESC".
- Tasks that need you have an amber edge and tint. Rows keep plan order; they never jump.
- One click selects and moves the colony to that agent. Clicking a selected row opens details. On phones, one click also closes the sheet and shows the card.
- An agent without its own render uses the bot image, not the Chief of Staff hub.
- **Agent names** (everywhere, including colony labels): UX Designer, Voice AI Engineer, Swift macOS Engineer, Chief of Staff. Rule: split on "-", capitalise each word, except ux→UX, ai→AI, ui→UI, api→API, qa→QA, ios→iOS, macos→macOS, of→of.
- States: loading is 3 placeholder rows; after 5 seconds add C41. Empty is C42–C45. Error is C46. Offline keeps the last rows.

### Task card
- Row 1: image, title (1 line, full on hover), status, agent, time, round, close. Row 2: the question if it needs you (2 lines), otherwise progress; then the buttons.
- Time is hidden when it is 0. In Live, show "Last update 2m ago" instead of a percentage, because the watcher only estimates progress.
- **Archive shows only for done or partial tasks**, so a stuck task can't be hidden. If an archived task is no longer done or partial, it comes back.
- If the selected task disappears (new step, scenario or session), clear the selection, close details and return to the overview.

### Details (inspector)
- Replaces the sidebar's middle and bottom regions; counters, mode and picker stay visible. Opening details with the sidebar closed opens the sidebar, and closing details closes it again.
- The 144 px header image becomes a 48 px image beside the title. Order: question and where to answer, send-back note, brief, report, up-front questions, recent activity, agent ID.
- Hide "round 0/2" and empty sections. File paths wrap. Times use the user's time zone (today they are UTC).
- States: no report yet is C54; no checklist is C55; offline keeps the last content under the banner.

### Gallery
- Cards show the **whole** render, never cropped, in a 4:3 area. Rows keep their height and the grid scrolls: 3 columns at ≥1024, 2 at 640–1023, 1 below.
- Drop the badge over the image and "Sector n". Subtitle is the agent name.
- "Show in colony" appears only if that agent has a task in this session, and on the hub, where it resets the view. Otherwise show C63.
- Loading: plain placeholder, same size. Image fails: C64, title stays. It can't be empty.

## 4. Copy

| ID | Where and when | Text |
| --- | --- | --- |
| C1 | Pill | Demo Replay / Live Watcher / Connecting / Offline / Error |
| C2 | View names | 3D / Diorama / Mesh |
| C3 | View tooltips | Rendered buildings you can orbit / Flat 2D view / Plain 3D shapes |
| C4 | Gallery button | Gallery |
| C5 | Reset button; tooltip | Reset view; Reset view (Esc) |
| C6 | Play tooltip | Play (Space) / Pause (Space) |
| C7 | Status button, first that applies | Loading… / No data / {n} needs you ("{n} need you" from 2) / {n} working / {n} verifying / {n} queued / All done / No tasks yet |
| C10 | Banner: never connected | Can't reach Live Watcher. Run `npm run start:server` in the dashboard folder, then try again. [Try again] [Open Demo Replay] |
| C11 | Banner: connection lost | Live Watcher disconnected. Showing data from {4m ago}. Reconnecting… [Reconnect now] [Open Demo Replay] |
| C12 | Banner: watcher error | Couldn't load this session. Try again, or choose another one. Reference: {code} [Try again], plus [Dismiss] only if older data is still showing |
| C13 | Banner: `NOT_FOUND`, `INVALID_SESSION_ID` | This session is no longer available. Choose another one. [Choose session] |
| C14 | Banner: unreadable update | Skipped an update that couldn't be read. New updates will still appear. [Dismiss] |
| C15 | Banner: one needs you | {Agent} needs you: {question} [Open details] |
| C16 | Banner: several need you | {n} tasks need you. [Show tasks] |
| C17 | Sidebar title; buttons | Colony status; Hide sidebar / Show sidebar (phones: Close tasks) |
| C18 | Counters | Blocked / Working / Verifying / Queued / Done |
| C19 | Counter tooltips | Working: Includes tasks being briefed or reporting back. Done: Includes partly finished tasks. |
| C20 | Needs you heading; button | Needs you ({n}); Open details |
| C21 | Escalated, no text / blocked, no text | Sent back twice and still failing its checks. Chief of Staff needs your decision. / Blocked, but the reason wasn't captured. |
| C22 | Where to answer: Claude / Antigravity / demo | Answer or continue in your Claude Code session. / Answer or continue in your Antigravity session. / This is a demo, so there's nothing to answer. Press Play to continue. |
| C23 | Branch missing | No Git branch |
| C24 | Request heading | Request · {Quick question / Small job / Medium job / Large job} |
| C25 | Notices | 1 notice / {n} notices. Latest: {text} |
| C26 | Connection is back (announced to screen readers, not shown) | Live Watcher connected |
| C30 | Demo picker label; options; help | Scenario; Full build, 5 tasks / Onboarding, 2 tasks; Sample data. Switch to Live Watcher to see your own sessions. |
| C31 | Live picker label; groups | Session; This project / Other projects |
| C32 | Session row | {title}; {project} · {branch} · {Claude Code / Antigravity} · {4m ago}; {n} blocked or {n} tasks (1 task) |
| C33 | No usable title | Untitled session |
| C34 | No sessions | No sessions yet |
| C35 | List refresh failed | Couldn't refresh the list. [Try again] |
| C36 | Phase | {Label}; Step {n} of 7 |
| C40 | Tasks heading; archive link | Tasks ({n}); Show {n} archived / Hide archived |
| C41 | Loading over 5 s | Still loading. Long sessions can take a while to read. |
| C42 | Live, no sessions | **Nothing to watch yet.** 1. Open Claude Code or Antigravity in your project. 2. Type `/chief-of-staff` and describe the job. 3. Tasks appear here as soon as there is a plan. [Open Demo Replay] |
| C43 | Live, session without tasks | **No tasks in this session.** Tasks appear once Chief of Staff has a plan. Type `/chief-of-staff` in that session to start one, or choose another session above. |
| C44 | Demo, step without tasks | **No tasks yet.** Tasks appear once Chief of Staff has a plan. Press Play to continue. |
| C45 | Everything archived | All tasks are archived. |
| C46 | Tasks failed to load, or never connected | Tasks can't be shown yet. See the message at the top of the screen. |
| C47 | Row badges | Round {n} / Escalated |
| C48 | Round tooltip, and the text under the send-back note in details | Sent back for fixes. After 2 rounds, Chief of Staff asks you. |
| C50 | Card buttons | Open details / Show in colony / Archive task / Restore task; Close task card |
| C51 | Card row 2 | Progress {n}% / Last update {2m ago} |
| C52 | Details, back button | Back to tasks |
| C53 | Details headings | Why {agent} needs you (the text below it can be a question or the reason an agent stopped) / Sent back: round {n} of 2, or Sent back: round {n} from round 3 on / Brief / Report / Questions answered up front / Recent activity / Agent ID |
| C54 | No report | No report yet. It appears when {agent} finishes. |
| C55 | No checklist | This brief has no checklist. |
| C56 | Brief and report labels | Goal, Context, Files to create, Done when, Constraints, If blocked; Status, Created or changed, How to verify, Assumptions, Questions, Proposed deletions |
| C57 | Live, checks the agent says it passed | Done when ({n} of {total} reported done); icon name: Reported done. A neutral icon, not a green tick, because the watcher doesn't check the work. The watcher's evidence line shows once when it is the same for every check |
| C58 | Card for an agent with no task, opened by clicking its building | {Agent}; No task in this session; {agent's description}; Close agent card |
| C60 | Gallery title; subtitle | Colony gallery; The Chief of Staff hub, the bot and the {8} agent buildings. |
| C61 | Bot card subtitle | Carries work between the hub and each building |
| C62 | Gallery buttons | Show in colony / Enlarge {title} / Previous image / Next image / Close image / Close gallery |
| C63 | Agent has no task | No task in this session |
| C64 | Image failed | Couldn't load this image. |

"4m ago" always has the exact local time on hover. C11 uses the time of the last snapshot, not of the disconnect. C42 also shows when both log sources are missing. Button text sits in [brackets].

## 5. Keyboard, focus and screen readers

- **Esc closes one thing per press, in this order:** session list, enlarged image, gallery, details, phone sheet, task card (which also returns to the overview). With nothing open, it resets the view.
- **Space plays or pauses only** in the demo, with no dialog or list open, and with focus on the page, the colony or the replay slider. On any other control, Space does what that control normally does. In Live it does nothing extra.
- **Tab order:** top bar, banner, sidebar, task card, colony.
- **Task list:** a list of buttons; Tab moves through them. Enter or Space selects and focus stays on the row; pressing again opens details. The selected row has `aria-current="true"` and the hint "Press again to open details". Its name reads title, status, agent, round.
- **Session list:** Enter, Space or Down opens it on the current session. Up, Down, Home and End move, Enter chooses, Esc or Tab closes. Focus returns to the button, whose name is "Session: {title}, {project}".
- **Details** is a labelled region, not a dialog. Focus moves to its heading on open and returns to the control that opened it on close. If that is gone, use the task's row, then the Tasks heading.
- **Phone sheet, gallery and enlarged image** are modal: focus moves to the close button, Tab stays inside, the rest is inert, focus returns to the opener. After "Show in colony", focus goes to the task card's "Open details" (for the hub, the Gallery button). In the enlarged image, Left and Right step and announce "{title}, {n} of {total}"; closing returns to that image's card.
- **Mode and view switches** are button groups with `aria-pressed`, not tabs. Icon-only buttons have the names in section 4 and are at least 36 × 36.
- **Announcements** use one polite live region. Live: a new "needs you" (C15), connection changes (C10–C14, C26), "All {n} tasks done". Demo while playing: "Step {n} of {total}: {label}". Counters are not a live region. The slider reads "Step 3 of 8, {label}".

## 6. Acceptance checks

Check at 1440 × 900, 1280 × 800, 1024 × 768, 768 × 1024 and 375 × 812.

**Must**
1. On load: Demo Replay, 3D view, step 3, no task selected, and the full blocked question visible without a click at every size.
2. No panel overlaps another panel at any size, sidebar open or closed.
3. Project and branch appear exactly once in Live and never in the demo.
4. At 375 px the colony, top bar and task card are visible on load or after selecting a task; the sheet opens and closes.
5. The left inset is always 0, and the scene receives the insets in section 2 as panels open and close.
6. Colony labels and beacons never cover a panel, the gallery or an enlarged image.
7. View switch reads 3D, Diorama, Mesh, in that order.
8. The five counters add up to the number of tasks at every step of both scenarios.
9. "max 3 active", "ESC", "Q&A", "Threads / Ledger" and "verified 3D assets" appear nowhere.
10. Every task row shows its status as a word; tasks that need you stand out in the list.
11. "Needs you" says where to answer, with the right app for `claude` and `antigravity`.
12. A report with "QUESTIONS: None." never shows as blocked.
13. All 16 replay captions can be read in full at 375 px and 1280 px.
14. Phase uses one label everywhere.
15. Session list: this project first, own project and branch on each row, no "0 tasks", no tags in titles.
16. Names read "UX Designer", "Voice AI Engineer", "Swift macOS Engineer" in the HUD and on colony labels.
17. With the watcher stopped, Live shows C10 and no demo tasks. Stopping it mid-session shows C11 with the last data.
18. Live with no sessions shows C42.
19. Esc and Space follow section 5, including Space on a focused button and in Live.
20. Focus moves and returns as described for details, session list, sheet, gallery and enlarged image.
21. Gallery cards show the whole subject, and no "Show in colony" button does nothing.
22. Archive is offered only on done or partial tasks.
23. Counters are not announced on every change; a new "needs you" is.
24. Live task cards show "Last update" instead of an estimated percentage.

**Nice to have**

25. Details show local time, a 48 px image and the agent ID last.
26. Agents without a render use the bot image.
27. Still-loading text appears after 5 seconds.
28. The colony eases to its new frame when panels open, and leaves a camera the user has moved.
