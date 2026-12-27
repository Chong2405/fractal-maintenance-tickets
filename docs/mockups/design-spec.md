# Maintenance Tickets | Interface specification

The [interactive prototype](index.html) and [screen collection](prototype.pdf) cover the two workspaces and the ticket lifecycle. The primary reference is page 2 of DTP-L2-2026. The reporter keeps the creation panel beside the board, with the amber action and three color-coded columns. Operators use that space for wider cards and reporter names. A drawer keeps the board in view while users read an incident, review its history or comment.

## Offline demonstration

Open `index.html` with its sibling CSS and JavaScript files. No server or installation is needed. Expand **Offline prototype emails** for a read-only list. Enter a fictional email below and **any non-empty, made-up value** in the password field. Never use a real password. Only this offline simulation accepts arbitrary values.

| Name | Role | Offline email |
| --- | --- | --- |
| Alex Reed | Reporter | `alex@example.test` |
| Casey Park | Reporter | `casey@example.test` |
| Jordan Blake | Operator | `jordan@example.test` |
| Morgan Lee | Operator | `morgan@example.test` |

1. Sign in as Alex Reed. Create an incident with a title, equipment code and description. Creation clears filters and puts the new card first in Pending.
2. Open the account menu and select **Sign Out**. Sign in as Jordan Blake through the same form. Open the new ticket, select **Assign to me**, then **Start Work**. An optional note goes into the start event.
3. Select **Resolve Ticket** and submit a diagnosis. Verify the final assignee and four events. Add a standalone comment to test follow-up.
4. Sign out, sign in as Alex and open the resolution notification. Check the final status and chronological activity. On phones, tap Resolved to find the card directly.
5. To test a handoff, sign out and sign in as Jordan, then reassign an open ticket to Morgan Lee. Jordan can still comment. Only Morgan can perform the next transition. Casey Park has a separate reporter list.

The browser checks that a password is present. The script immediately clears the field without reading, transmitting or saving its value. An unknown email triggers the invalid credentials alert after the loading state. Sign-out clears the identity, filters, menus, notifications, dialogs, drafts and feedback. The ticket list and history stay in memory so the next account can see authorized changes. Reload resets the 12 synthetic tickets. No real sessions, database writes or server authorization run here.

To preview expiration while signed in, run `window.dispatchEvent(new Event("prototype:expire"))` in the local page's browser console. This triggers the same view cleanup as sign-out and displays the informational notice below. It does not run a timer or change ticket history.

## Production authentication handoff

These are approved requirements for the future React and Express implementation. Keep the **Demo accounts** section pointing to the project README for documented accounts. Omit the offline email list and placeholder instructions. Use the same email and password form for both roles.

- **Sign-in.** Obtain session-bound proof from `GET /api/auth/csrf`. Send `X-CSRF-Token` with every POST and PUT, including `POST /api/auth/login` and logout. Verify the Argon2id password hash on the server, regenerate the session on success and fetch fresh proof. A login 401 shows “Invalid email or password.” in the form alert.
- **Session.** Use `express-session` and `express-mysql-session` with MySQL and the shared `mysql2` pool where compatible. The browser manages the HttpOnly `sid` cookie with Secure over HTTPS, SameSite=Lax and Path=/. Keep proof in memory. Never store plaintext passwords or put authentication tokens in localStorage. Restore a valid identity through `GET /api/auth/me` on reload and fetch current proof.
- **Account and logout.** Show the name, role and **Sign Out** in the account menu at every width. Require `POST /api/auth/logout` before signing in as another user. The server invalidates the session and expires the cookie. Return to a clean sign-in form.
- **Expiration.** The server enforces 30 minutes of inactivity and an absolute limit of 8 hours from successful login, whichever comes first. Activity resets only the idle limit. On logout or a protected 401, cancel private queries, clear TanStack Query data and CSRF proof, discard drafts and close protected views. Prevent late responses from restoring previous data. For a previously authenticated view, a protected 401 returns to sign-in with “Your session has expired. Please sign in again.” Use a polite status region above the form, blue text on a light blue background and focus on email. An anonymous initial visit or normal logout shows no warning.
- **Other failures.** For invalid CSRF proof (403), refresh proof and allow manual resubmission. A permission denial (403) or invalid business input (422) leaves the user signed in. See the [API contract](../api/api-contract.md) for response details.

## Visual tokens

| Use | Value |
| --- | --- |
| Canvas, lane, surface | `#F5F7FA`, `#EBEFF5`, `#FFFFFF` |
| Headings, primary text, secondary text | `#12315B`, `#172B4D`, `#586B85` |
| Dividers, input borders, placeholder | `#DCE3EC`, `#CBD5E1`, `#68788D` |
| Primary and hover | `#215AD7`, `#1846B1`, white text |
| Create and hover | `#FFB31A`, `#F5A20B`, text `#28200B` |
| Resolve and hover | `#087551`, `#07573E`, white text |
| Error, focus ring | `#B42318`, `#4277EC` |
| Pending | Clock, `#894900` on `#FFEDCA` |
| In Progress | Dashed circle, `#194FAE` on `#DCEAFF` |
| Resolved | Checked circle, `#096646` on `#D4F4E5` |
| Card shadow | `0 2px 4px #12315B08, 0 1px 2px #12315B05` |
| Overlay and dialog shadow | `#0B22445C` backdrop, `0 18px 60px #10213B26` shadow |

Use Inter with Segoe UI and Arial fallbacks. The browser uses installed fonts, so line wrapping can vary. Body text is 14px/1.5 at 400. Metadata uses 12–13px. Labels use 13px at 600, card titles 16px at 600, section headings 20px at 700, drawer titles 24px and page titles 28px at 700. Headings use 1.28 line height. Use Lucide line icons at 18px with 1.8 stroke and a 23px wrench in the identity mark.

Use a 4px spacing base with 6, 10, 14, 18 and 22px intermediate steps for compact groups. Typical gaps are 8px for icon and text, 12px between cards, 18px between fields or lanes and 24px between sections. Corners are 8px for inputs, 9px for buttons, 11px for cards, 15px for board panels and 16px for dialogs. Use a 20px radius for sign-in and status pills.

## Responsive layout

| Viewport | Behavior |
| --- | --- |
| 1320px and up | Center a 1640px maximum shell with 3.1vw horizontal padding clamped to 22–56px. Header height 74px. Reporter form width 24% with 282px minimum. Leave 22px before the three equal lanes and 18px between them. |
| 1100–1319px | Keep the four-part reporter layout. Reduce the panel gap to 16px and lane gap to 12px. Use 11px lane padding, 14px card padding and 18px form padding. |
| 760–1099px | Keep three lanes. Use 20px page gutters and a New ticket button that opens the existing form in a dialog. Hide the workspace caption. Wrap filters as needed. |
| Below 760px | Use 16px gutters, a 64px header, initials menu, 23px title, 16px form text and 44px primary touch controls. Show one lane at a time with three status buttons and counts. A single applied status filter replaces the switcher with that lane's label. Stack date fields and expand the detail drawer to the full viewport. |

The operator board always uses the full content width. A single filtered lane arranges cards in a grid with a 270px target minimum, capped by available width. Desktop details use a 570px right drawer with a sticky 66px header, 28px side padding and independent scrolling. Action dialogs are at most 468px wide with 16px minimum viewport clearance, internal scrolling and 24px horizontal padding on desktop. The login panel is at most 462px wide. The demo instructions wrap below the sign-in button. The account popover is at most 280px wide.

## Component behavior

- **Header.** The application mark and title anchor the left side. The bell, initials, name, role and account menu sit on the right. On phones the account menu reveals the full identity. Production sign-out invalidates the server session and clears private cached data.
- **Forms.** Persistent labels, 1px borders, 10px by 12px input padding and character counters for text areas. Show the first field error next to the input, mark it invalid and focus it. Clear that feedback on correction. Count Unicode code points. Reject whitespace-only input. Creation requires title 3–150, asset code 1–100 and description 10–2,000. Diagnosis requires 5–2,000 characters. Comments require 1–1,000 when supplied. An omitted start-work comment is valid.
- **Buttons.** Use blue for primary actions, amber for creation and green for final resolution. Use white outlined controls for filters, secondary actions and cancellation. Use link styling for clearing filters or selecting oneself. The password visibility icon updates its accessible name. Show a disabled loading label during sign-in. For real mutations disable repeated submission while a request is pending.
- **Cards.** A single button opens details. Show ID and local creation date, title, compact asset tag, reporter for operators, then a divider and assignee with initials or an outlined Unassigned icon. Add “(you)” for the current assignee. Keep long titles readable, truncate long codes on cards and expose the complete value in details. Latest creation appears first, then highest ticket ID. No dragging.
- **Filters.** Both toolbar controls open one dialog, focusing the relevant input. Combine status and either or both dates. Reject reversed ranges. Interpret dates in the viewer's time zone, including both selected days. Send the start midnight as `createdFrom` and midnight after the final day as `createdBefore` in UTC. Clear restores authorized tickets. For empty lanes use an inbox icon and “No tickets here”.
- **Drawer and actions.** Keep the ID, status and close control visible. Show title, description, asset, creation timestamp, reporter and assignee above actions and activity. The assignment dialog lists operators including the actor. Its Assign to me shortcut selects the caller for confirmation. The drawer shortcut assigns directly. Duplicate assignment displays an informational message and adds no event.
- **Activity.** Show oldest first by timestamp and numeric event ID. Preserve the actor for each creation, assignment, reassignment, status change and comment. Show previous and new values when relevant. Keep the optional start note and final diagnosis inside their respective status events. Use a green diagnosis block. Standalone comments remain available after resolution.
- **Bell and feedback.** Read up to 20 recent authorized events, newest first. Reporters see changes to their tickets' status. Operators see events assigning or reassigning tickets to them. Suppress the actor's own bell entries. Selecting an item opens the ticket. Show “No recent notifications” when empty. Use a polite status toast for 3.5 seconds after successful changes. There is no persistent read tracking.
- **Production states.** Use card-sized skeletons during the initial list request, keep visible data while refreshing, and provide retry on load failure. Keep drafts after rejected writes. Show validation errors inline, clear private results on session expiry, and refresh current state after a conflict. The offline demo simulates local validation, sign-in loading, empty results and successful writes.

## Permissions

| Context | Visible actions |
| --- | --- |
| Reporter | Create, filter, view own details and history, comment on own tickets in all statuses |
| Operator on unassigned Pending | Assign to self or another operator and comment |
| Current assignee on Pending | Reassign, start work with an optional comment, comment |
| Current assignee on In Progress | Reassign, resolve with diagnosis, comment |
| Other operator on active ticket | View, comment, assign or reassign. Identify who may perform the next transition. |
| Resolved | Authorized viewing and comments. Freeze the assignee and hide maintenance actions. |

Assignment preserves status. The current assignee alone may perform Pending → In Progress → Resolved. The backend must enforce permissions and current state even for direct requests. Use the [business rules](../requirements.md) and [API contract](../api/api-contract.md) for the implementation.

## React handoff

| Prototype | React implementation |
| --- | --- |
| Header, account menu, notification list | React components with shadcn/ui Dropdown Menu and Popover, Avatar, Button and Lucide React icons |
| Board, lanes, switcher and cards | Typed React components, Tailwind CSS grid and responsive variants, shadcn/ui Badge and single-select Toggle Group. Keep each card one keyboard-operable control. |
| Sign-in, creation, filters and action forms | React Hook Form with Zod schemas matching OpenAPI. Use shadcn/ui Input, Textarea, Select, Label and Dialog. Preserve character-count semantics across layers. |
| Details and activity | shadcn/ui Sheet with a scrollable body, semantic ordered list and nested action dialogs. Keep focus within the topmost dialog. |
| Data and feedback | TanStack Query keyed by session identity, filters and ticket ID. Invalidate affected list, detail, history and bell queries after committed writes. Use the approved cookie and CSRF flow and a live region for feedback. |

Preserve text labels alongside colors, visible focus outlines, keyboard activation, Escape dismissal, focus return and programmatic error descriptions. Keep the close button reachable in long drawers. Test with keyboard, touch, zoom and a screen reader before production release. The prototype's Lucide sprite includes its license notices in the HTML.
