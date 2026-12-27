"use strict";

const $ = selector => document.querySelector(selector);
const root = $("#app");
const drawer = $("#drawer");
const editor = $("#editor");
const toast = $("#toast");
const statuses = ["PENDING", "IN_PROGRESS", "RESOLVED"];
const labels = ["Pending", "In Progress", "Resolved"];
const statusIcons = ["clock-3", "circle-dashed", "circle-check"];
const users = [
  { name: "Alex Reed", role: "Reporter", email: "alex@example.test" },
  { name: "Jordan Blake", role: "Operator", email: "jordan@example.test" },
  { name: "Morgan Lee", role: "Operator", email: "morgan@example.test" },
  { name: "Casey Park", role: "Reporter", email: "casey@example.test" },
];
const tickets = [];
let user = null;
let current = null;
let nextId = 1049;
let eventId = 0;
let filters = {};
let mobileStatus = "PENDING";
let toastTimer;
let popoverTrigger;
let returnCard;
const compact = matchMedia("(max-width: 1099px)");
const date = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });
const time = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" });

function escapeText(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function icon(name) {
  return `<svg aria-hidden="true" class="icon"><use href="#i-${name}"></use></svg>`;
}

function brand() {
  return `<div class="brand"><span class="mark">${icon("wrench")}</span>Maintenance Tickets</div>`;
}

function avatar(person) {
  const initials = person.name.split(" ").map(part => part[0]).join("");
  return `<span aria-hidden="true" class="avatar person-${users.indexOf(person)}">${initials}</span>`;
}

function badge(status) {
  const i = statuses.indexOf(status);
  return `<span class="badge ${status}">${icon(statusIcons[i])}${labels[i]}</span>`;
}

function stamp(instant) {
  return `<time datetime="${instant.toISOString()}">${date.format(instant)} · ${time.format(instant)}</time>`;
}

function notify(message) {
  clearTimeout(toastTimer);
  (drawer.open ? drawer : document.body).append(toast);
  toast.textContent = message;
  toastTimer = setTimeout(() => { toast.textContent = ""; }, 3500);
}

function log(ticket, eventType, actor, fields = {}, occurredAt = new Date()) {
  ticket.events.push({ id: String(++eventId), eventType, actor, occurredAt, ...fields });
}

function makeTicket(id, reporter, title, assetCode, description, createdAt) {
  const ticket = { id, reporter, title, assetCode, description, createdAt, status: "PENDING", assignee: null, events: [] };
  log(ticket, "CREATED", reporter, { newStatus: "PENDING" }, createdAt);
  tickets.unshift(ticket);
  return ticket;
}

function assign(ticket, actor, operator, at) {
  if (actor.role !== "Operator" || operator?.role !== "Operator" || ticket.status === "RESOLVED") return false;
  const previousAssignee = ticket.assignee;
  if (previousAssignee === operator) return false;
  ticket.assignee = operator;
  log(ticket, previousAssignee ? "REASSIGNED" : "ASSIGNED", actor, { previousAssignee, newAssignee: operator }, at);
  return true;
}

function transition(ticket, actor, target, text, at) {
  if (actor.role !== "Operator" || ticket.assignee !== actor) return false;
  const previousStatus = ticket.status;
  const start = previousStatus === "PENDING" && target === "IN_PROGRESS";
  const finish = previousStatus === "IN_PROGRESS" && target === "RESOLVED";
  if (!start && !finish) return false;
  if (finish && !valid(text, 5, 2000)) return false;
  if (start && text && !valid(text, 1, 1000)) return false;
  ticket.status = target;
  const fields = { previousStatus, newStatus: target };
  if (finish) fields.diagnosis = text;
  if (start && text) fields.comment = text;
  log(ticket, "STATUS_CHANGED", actor, fields, at);
  return true;
}

// Synthetic events use the same assignment and transition rules as the interactive demo.
function seed() {
  const records = [
    [1035, 0, "Card reader not responding", "ATM-0420", "The lobby ATM returns the card before prompting for a PIN.", 2, 2, "Cleaned the reader and tested three card insertions."],
    [1037, 3, "Loose handrail on stairs", "STAIR-02", "The second-floor handrail moves when people grip it.", 1, 2, "Replaced two anchors and checked the mounting brackets."],
    [1039, 0, "Lobby lights flickering", "LGT-012", "Lights above the visitor desks flicker throughout the day.", 1, 2, "Replaced the faulty LED driver and tested the circuit."],
    [1040, 0, "Air conditioner leaking", "AC-003", "Water is dripping from the ceiling unit near the west meeting room.", 2, 2, "Cleared the drain line and checked the condensate pump."],
    [1041, 0, "Elevator door sensor fault", "LIFT-02", "The doors reopen several times before the elevator can leave the floor.", 2, 1],
    [1042, 3, "Generator test failed", "GEN-01", "The backup generator failed to start during the weekly test.", 1, 1],
    [1043, 0, "UPS alarm in server room", "UPS-008", "A repeating battery alarm started on the backup power unit this morning.", 1, 1],
    [1044, 0, "Printer paper jam", "PRN-021", "Paper is stuck behind the tray on the second floor.", 1, 0],
    [1045, 3, "Exit sign is dark", "LGT-019", "The emergency exit sign at the north staircase is off.", null, 0],
    [1046, 0, "Water leak on second floor", "PIPE-204", "A slow leak is forming a puddle beside the kitchen sink.", 2, 0],
    [1047, 3, "Warehouse door stuck", "DOOR-07", "The roller door at receiving stops halfway up.", 1, 0],
    [1048, 0, "ATM out of service", "ATM-0451", "The terminal screen is blank and the keypad does not respond.", null, 0],
  ];
  for (const [id, owner, title, code, description, operator, stage, diagnosis] of records) {
    const at = minutes => new Date(Date.now() - ((1048 - id) * 16 * 60 + 45 - minutes) * 60000);
    const ticket = makeTicket(id, users[owner], title, code, description, at(0));
    if (operator === null) continue;
    const person = users[operator];
    if (id === 1043) assign(ticket, users[2], users[2], at(4));
    assign(ticket, id === 1043 ? users[2] : person, person, at(10));
    if (stage > 0) transition(ticket, person, "IN_PROGRESS", id === 1043 ? "Checking the battery modules." : "", at(25));
    if (stage === 2) transition(ticket, person, "RESOLVED", diagnosis, at(37));
  }
}
function visible(ticket) {
  return user && (user.role === "Operator" || user === ticket.reporter);
}

function login(expired = false) {
  const wasSignedIn = Boolean(user);
  user = null;
  current = null;
  filters = {};
  mobileStatus = "PENDING";
  returnCard = null;
  popoverTrigger = null;
  clearTimeout(toastTimer);
  toast.textContent = "";
  if (drawer.contains(toast)) document.body.append(toast);
  for (const dialog of [editor, drawer]) {
    if (dialog.open) dialog.close();
    dialog.replaceChildren();
  }
  root.innerHTML = `<main class="login">
    <section class="login-panel" aria-labelledby="welcome">
      ${brand()}
      <h1 id="welcome">Sign in</h1>
      <p>Access your maintenance workspace.</p>
      <div id="session-message" role="status"></div>
      <form id="login" autocomplete="off">
        <label>Email address<div class="input-icon">${icon("mail")}<input id="email" type="email" placeholder="name@example.com" autocomplete="off" aria-describedby="session-message login-message" required></div></label>
        <label for="password">Password</label>
        <div class="input-icon">${icon("lock-keyhole")}<input id="password" type="password" placeholder="Enter a demo value" autocomplete="off" aria-describedby="offline-hint login-message" required>
          <button class="square" type="button" data-action="password" aria-label="Show password">${icon("eye")}</button>
        </div>
        <div id="login-message" role="alert"></div>
        <button class="primary full" type="submit">Sign in ${icon("arrow-right")}</button>
      </form>
      <h2 class="demo-divider">Demo accounts</h2>
      <p class="demo-copy">See the project README for reporter and operator access.</p>
      <details class="demo-guide">
        <summary>Offline prototype emails</summary>
        ${users.map(person => `<p><b>${person.role}</b> ${person.email}</p>`).join("")}
      </details>
      <p class="demo-copy" id="offline-hint">For this offline prototype, enter any made-up password. Never use a real one.</p>
    </section>
  </main>`;
  if (expired) $("#session-message").textContent = "Your session has expired. Please sign in again.";
  window.scrollTo(0, 0);
  if (wasSignedIn) $("#email").focus({ preventScroll: true });
}

// Offline preview of a protected request returning 401. No session or timer runs here.
window.addEventListener("prototype:expire", () => {
  if (user) login(true);
});

function profile(person) {
  return `${avatar(person)}<span class="identity"><b>${person.name}</b><small>${person.role}</small></span>`;
}

function workspace(person) {
  user = person;
  const reporter = user.role === "Reporter";
  root.innerHTML = `<header><div class="container top">
      ${brand()}<span class="workspace">${icon("panels-top-left")} Ticket board</span>
      <div class="menus">
        <button class="square" id="bell" data-action="bell" aria-label="Notifications" aria-expanded="false" aria-controls="popover">${icon("bell")}</button>
        <button class="account" data-action="account" aria-label="${user.name}, ${user.role}, account menu" aria-expanded="false" aria-controls="popover">
          ${profile(user)}${icon("chevron-down")}
        </button>
      </div>
    </div></header>
    <main class="container board">
      <div class="toolbar">
        <h1 tabindex="-1">${reporter ? "My tickets" : "All tickets"}</h1>
        ${reporter ? `<button class="accent compact-create" data-action="create">${icon("plus")} New ticket</button>` : ""}
        <div class="filters">
          <button data-action="filters" id="status-filter">${icon("list-filter")} All statuses</button>
          <button data-action="dates" id="date-filter">${icon("calendar-days")} Date range</button>
          <button data-action="clear" class="link" hidden>Clear filters</button>
        </div>
      </div>
      <div class="layout ${reporter ? "reporter" : ""}">
        ${reporter ? `<aside class="create-panel"><h2>${icon("clipboard-plus")}New ticket</h2>${creation()}</aside>` : ""}
        <div class="board-content">
          <div id="status-switch" role="group" aria-label="Show tickets by status"></div>
          <div class="lanes" id="lanes"></div>
        </div>
      </div>
    </main>
    <section id="popover" class="popover" hidden aria-labelledby="popover-title"></section>`;
  renderBoard();
  $(".board h1").focus();
  window.scrollTo(0, 0);
}

function field(name, label, hint, min, max, multiline = false, optional = false) {
  const control = multiline ? "textarea" : "input";
  return `<div class="field">
    <label for="${name}">${label}${optional ? " (optional)" : ""}</label>
    <${control} name="${name}" id="${name}" data-min="${min}" data-max="${max}" placeholder="${hint}"
      aria-describedby="${name}-error" ${optional ? "" : "required"}>${multiline ? "</textarea>" : ""}
    <div class="field-info"><span class="error" id="${name}-error"></span>
      ${multiline ? `<small class="counter">0 / ${max.toLocaleString("en-US")}</small>` : ""}
    </div></div>`;
}

function creation() {
  return `<form data-form="create" novalidate>
    ${field("title", "Title", "Briefly describe the issue", 3, 150)}
    ${field("assetCode", "Equipment or asset code", "e.g. ATM-0451", 1, 100)}
    ${field("description", "Description", "What happened? Include any relevant details.", 10, 2000, true)}
    <button class="accent full">${icon("plus")}Create Ticket</button>
  </form>`;
}

function personLabel(person) {
  if (!person) return `<span class="unassigned">${icon("user-round")} Unassigned</span>`;
  return `<span class="assigned">${avatar(person)}${person.name}${person === user ? " (you)" : ""}</span>`;
}

function card(ticket) {
  return `<button class="ticket" data-ticket="${ticket.id}">
    <span class="card-top"><strong>#${ticket.id}</strong><time>${date.format(ticket.createdAt)}</time></span>
    <span class="card-title">${escapeText(ticket.title)}</span>
    <span class="asset ${ticket.status}">${icon("tag")}<span>${escapeText(ticket.assetCode)}</span></span>
    ${user.role === "Operator" ? `<span class="author">Reported by ${ticket.reporter.name}</span>` : ""}
    <span class="card-bottom">${personLabel(ticket.assignee)}${icon("chevron-right")}</span>
  </button>`;
}

function localMidnight(value, offset = 0) {
  const day = new Date(value + "T00:00:00");
  day.setDate(day.getDate() + offset);
  return day;
}

function renderBoard() {
  const { status, from, to } = filters;
  const shown = tickets.filter(ticket => visible(ticket)
    && (!from || ticket.createdAt >= localMidnight(from))
    && (!to || ticket.createdAt < localMidnight(to, 1)));
  const selected = status ? [status] : statuses;
  $("#status-switch").hidden = Boolean(status);
  $("#status-switch").innerHTML = statuses.map((value, index) => {
    const count = shown.filter(ticket => ticket.status === value).length;
    return `<button class="${value}" data-lane="${value}" aria-pressed="${value === mobileStatus}">
      ${labels[index]} <b>${count}</b></button>`;
  }).join("");
  $("#lanes").innerHTML = selected.map(value => {
    const items = shown.filter(ticket => ticket.status === value);
    return `<section class="lane ${value === mobileStatus ? "active" : ""}" aria-label="${labels[statuses.indexOf(value)]}">
      <h2>${badge(value)}<span class="count">${items.length}</span></h2>
      ${items.map(card).join("") || `<div class="empty">${icon("inbox")}No tickets here</div>`}
    </section>`;
  }).join("");
  $("#lanes").classList.toggle("single", Boolean(status));
  $("#status-filter").innerHTML = icon("list-filter") + (status ? labels[statuses.indexOf(status)] : "All statuses") + icon("chevron-down");
  const range = [from && date.format(localMidnight(from)), to && date.format(localMidnight(to))];
  $("#date-filter").innerHTML = icon("calendar-days") + (from && to ? range.join(" – ") : from ? "From " + range[0] : to ? "Through " + range[1] : "Date range");
  $('[data-action="clear"]').hidden = !(from || to || status);
}

function notifications() {
  return tickets.filter(visible).flatMap(ticket => ticket.events
    .filter(event => event.actor !== user && (user.role === "Reporter"
      ? event.eventType === "STATUS_CHANGED"
      : ["ASSIGNED", "REASSIGNED"].includes(event.eventType) && event.newAssignee === user))
    .map(event => ({ ticket, event })))
    .sort((a, b) => b.event.occurredAt - a.event.occurredAt || (BigInt(a.event.id) < BigInt(b.event.id) ? 1 : -1))
    .slice(0, 20);
}

function closeMenu(focus = false) {
  if (!$("#popover") || $("#popover").hidden) return;
  $("#popover").hidden = true;
  popoverTrigger.setAttribute("aria-expanded", "false");
  if (focus) popoverTrigger.focus();
}

function menu(button) {
  const popover = $("#popover");
  const alreadyOpen = popoverTrigger === button && !popover.hidden;
  closeMenu();
  if (alreadyOpen) return;
  popoverTrigger = button;
  button.setAttribute("aria-expanded", "true");
  const bell = button.id === "bell";
  const content = bell ? notifications().map(({ticket, event}) => {
    const action = event.newAssignee ? "Assigned to you" : labels[statuses.indexOf(event.newStatus)];
    return `<button data-ticket="${ticket.id}"><span><b>#${ticket.id} · ${action}</b>
      <span class="notice-title">${escapeText(ticket.title)}</span>${stamp(event.occurredAt)}</span>${icon("chevron-right")}</button>`;
  }).join("") || `<div class="empty">${icon("bell")}No recent notifications</div>`
    : `<div class="current-user">${profile(user)}</div>
       <button data-action="logout">${icon("log-out")}Sign Out</button>`;
  popover.innerHTML = `<h2 id="popover-title">${bell ? "Notifications" : "Account"}<button class="square" data-action="close-menu" aria-label="Close menu">${icon("x")}</button></h2>${content}`;
  popover.hidden = false;
  popover.querySelector("button").focus();
}

function timeline(ticket) {
  return ticket.events.map(event => {
    let text, symbol;
    switch (event.eventType) {
      case "CREATED":
        text = "created this ticket.";
        symbol = "clipboard-plus";
        break;
      case "ASSIGNED":
        text = event.actor === event.newAssignee ? "self-assigned this ticket." : "assigned this ticket to " + event.newAssignee.name + ".";
        symbol = "user-round-check";
        break;
      case "REASSIGNED":
        text = event.actor === event.previousAssignee ? `reassigned this ticket to ${event.newAssignee.name}.`
          : `reassigned this ticket from ${event.previousAssignee.name} to ${event.newAssignee.name}.`;
        symbol = "arrow-left-right";
        break;
      case "STATUS_CHANGED":
        text = `changed the status from ${labels[statuses.indexOf(event.previousStatus)]} to ${labels[statuses.indexOf(event.newStatus)]}.`;
        symbol = event.newStatus === "RESOLVED" ? "circle-check" : "play";
        break;
      case "COMMENTED":
        text = "added a comment.";
        symbol = "message-square";
    }
    return `<li><span class="event-icon ${event.newStatus || ""}">${icon(symbol)}</span>
      <div><b>${event.actor.name}</b> ${text}
        ${event.diagnosis ? `<p class="diagnosis"><b>Diagnosis</b>${escapeText(event.diagnosis)}</p>` : ""}
        ${event.comment ? `<p>${escapeText(event.comment)}</p>` : ""}
        ${stamp(event.occurredAt)}
      </div></li>`;
  }).join("");
}

function controls(ticket) {
  if (user.role !== "Operator" || ticket.status === "RESOLVED") return "";
  const mine = ticket.assignee === user;
  const unassigned = !ticket.assignee;
  const pending = ticket.status === "PENDING";
  return `<section class="maintenance">
    ${mine ? "" : `<p>${unassigned ? "Assign an operator before starting work." : "Only " + ticket.assignee.name + " can " + (pending ? "start work." : "resolve this ticket.")}</p>`}
    <div class="actions">
      <button data-action="assign">${icon("user-round-plus")}${unassigned ? "Assign" : "Reassign"}</button>
      ${mine ? `<button class="${pending ? "primary" : "success"}" data-action="${pending ? "start" : "resolve"}">${icon(pending ? "play" : "circle-check")}${pending ? "Start Work" : "Resolve Ticket"}</button>`
        : `<button class="primary" data-action="mine">Assign to me</button>`}
    </div>
  </section>`;
}

function showDetails(ticket, showLatest = false) {
  if (!ticket || !visible(ticket)) return;
  current = ticket;
  returnCard = `.ticket[data-ticket="${ticket.id}"]`;
  if (drawer.contains(toast)) document.body.append(toast);
  drawer.innerHTML = `<div class="detail-top">
      <b>#${ticket.id}</b>${badge(ticket.status)}
      <button class="square" aria-label="Close ticket" data-action="close">${icon("x")}</button>
    </div>
    <div class="detail-body">
      <h2 id="ticket-title">${escapeText(ticket.title)}</h2>
      <p class="description">${escapeText(ticket.description)}</p>
      <dl>
        <div><dt>Equipment or asset code</dt><dd class="code">${escapeText(ticket.assetCode)}</dd></div>
        <div><dt>Created</dt><dd>${stamp(ticket.createdAt)}</dd></div>
        <div><dt>Reported by</dt><dd>${personLabel(ticket.reporter)}</dd></div>
        <div><dt>Assigned to</dt><dd>${personLabel(ticket.assignee)}</dd></div>
      </dl>
      ${controls(ticket)}
      <section class="activity"><h3>Activity</h3><ol>${timeline(ticket)}</ol></section>
      <form data-form="comment" novalidate>
        ${field("comment", "Add a comment", "Write a comment…", 1, 1000, true)}
        <button class="primary">${icon("send")}Add Comment</button>
      </form>
    </div>`;
  if (!drawer.open) drawer.showModal();
  drawer.querySelector(".square").focus({ preventScroll: true });
  drawer.scrollTop = showLatest ? drawer.scrollHeight : 0;
}

function filtersForm() {
  return `<label>Status<select name="status"><option value="">All statuses</option>
    ${statuses.map((value, i) => `<option value="${value}" ${filters.status === value ? "selected" : ""}>${labels[i]}</option>`).join("")}
    </select></label>
    <fieldset><legend>Creation date</legend>
      <div class="dates">
        <label>Start date<input name="from" type="date" value="${filters.from || ""}"></label>
        <label>End date<input name="to" type="date" value="${filters.to || ""}" aria-describedby="range-error"></label>
      </div>
      <span class="error" role="alert" id="range-error"></span>
    </fieldset>
    <div class="actions"><button type="button" class="link" data-action="clear">Clear filters</button><button class="primary">Apply filters</button></div>`;
}

function openEditor(kind) {
  const ticket = current;
  const assigning = kind === "assign";
  const formTitle = {
    filters: "Filter tickets", create: "New ticket", start: "Start Work", resolve: "Resolve Ticket",
    assign: ticket?.assignee ? "Reassign" : "Assign",
  }[kind];
  let content = "";
  if (kind === "filters") content = filtersForm();
  else if (kind !== "create") {
    if (!ticket || user.role !== "Operator" || ticket.status === "RESOLVED") return;
    if (!assigning && ticket.assignee !== user) return;
    content = `<div class="summary"><span>#${ticket.id} ${badge(ticket.status)}</span><b>${escapeText(ticket.title)}</b></div>`;
    if (assigning) {
      content += `<p>Currently assigned to <b>${ticket.assignee?.name || "no one"}</b></p>
        <label>Operator<select name="operator" required>
          <option value="">Select an operator</option>
          ${users.map((person, i) => person.role === "Operator" ? `<option value="${i}" ${person === ticket.assignee ? "selected" : ""}>${person.name}${person === user ? " (you)" : ""}</option>` : "").join("")}
        </select></label>
        <button data-action="choose-me" class="link" type="button">Assign to me</button>`;
    } else if (kind === "start") {
      content += field("startComment", "Comment", "Add a note about the work…", 1, 1000, true, true);
    } else {
      content += field("diagnosis", "Diagnosis", "Describe the cause and how you fixed it…", 5, 2000, true);
    }
    content += `<div class="actions"><button type="button" data-action="cancel">Cancel</button>
      <button class="${kind === "resolve" ? "success" : "primary"}">${formTitle}</button></div>`;
  }
  editor.innerHTML = `<div class="editor-top"><h2 id="editor-title">${formTitle}</h2><button class="square" data-action="cancel" aria-label="Close dialog">${icon("x")}</button></div>`;
  if (kind === "create") editor.append($(".create-panel form"));
  else editor.insertAdjacentHTML("beforeend", `<form data-form="${kind}">${content}</form>`);
  editor.showModal();
  editor.querySelector("input, textarea, select").focus();
}

function valid(text, min, max) {
  const length = [...text].length;
  return text.trim().length > 0 && length >= min && length <= max;
}

function validate(form) {
  for (const input of form.querySelectorAll("[data-min]")) {
    const min = Number(input.dataset.min);
    const max = Number(input.dataset.max);
    if (!input.required && !input.value) continue;
    if (!valid(input.value, min, max)) {
      const label = input.labels[0].textContent.replace(" (optional)", "");
      $("#" + input.id + "-error").textContent = !input.value.trim()
        ? `${label} cannot be blank.` : `Enter ${min} to ${max.toLocaleString("en-US")} characters.`;
      input.setAttribute("aria-invalid", "true");
      input.focus();
      return false;
    }
  }
  return true;
}

function saveAssignment(person) {
  if (!current || !visible(current) || user.role !== "Operator" || current.status === "RESOLVED" || person?.role !== "Operator") return;
  const changed = assign(current, user, person);
  if (editor.open) editor.close();
  if (changed) {
    renderBoard();
    showDetails(current);
  }
  notify(changed ? `Ticket #${current.id} assigned to ${person.name}.` : "Already assigned to this operator.");
}

document.addEventListener("input", event => {
  const input = event.target;
  if (input.form?.id === "login") $("#login-message").textContent = "";
  if (input.dataset.max) {
    input.removeAttribute("aria-invalid");
    $("#" + input.id + "-error").textContent = "";
    const counter = input.closest(".field").querySelector(".counter");
    if (counter) counter.textContent = `${[...input.value].length} / ${Number(input.dataset.max).toLocaleString("en-US")}`;
  }
  if (input.type === "date") {
    $("#range-error").textContent = "";
    editor.querySelector('[name="to"]').removeAttribute("aria-invalid");
  }
});

document.addEventListener("submit", event => {
  event.preventDefault();
  const form = event.target;
  if (form.id === "login") {
    const submit = form.querySelector('[type="submit"]');
    if (user || submit.disabled || !form.reportValidity()) return;
    // The browser checks required. Never read or retain the offline password.
    const person = users.find(item => item.email === $("#email").value.trim().toLowerCase());
    $("#password").value = "";
    if ($("#password").type === "text") $('[data-action="password"]').click();
    $("#session-message").textContent = "";
    $("#login-message").textContent = "";
    for (const control of form.elements) control.disabled = true;
    submit.textContent = "Signing in…";
    setTimeout(() => {
      if (!form.isConnected || user) return;
      if (person) return workspace(person);
      for (const control of form.elements) control.disabled = false;
      submit.innerHTML = "Sign in " + icon("arrow-right");
      $("#login-message").textContent = "Invalid email or password.";
      $("#email").focus();
    }, 550);
    return;
  }
  if (!user || !validate(form)) return;
  const values = Object.fromEntries(new FormData(form));
  const kind = form.dataset.form;
  if (kind === "filters") {
    if (values.from && values.to && localMidnight(values.from) > localMidnight(values.to)) {
      $("#range-error").textContent = "End date must be on or after the start date.";
      form.elements.to.setAttribute("aria-invalid", "true");
      form.elements.to.focus();
      return;
    }
    filters = values;
    if (values.status) mobileStatus = values.status;
    editor.close();
    renderBoard();
    return;
  }
  if (kind === "create" && user.role === "Reporter") {
    const ticket = makeTicket(nextId++, user, values.title, values.assetCode, values.description, new Date());
    form.reset();
    form.querySelector(".counter").textContent = "0 / 2,000";
    filters = {};
    mobileStatus = "PENDING";
    if (editor.open) editor.close();
    renderBoard();
    $(".ticket").focus();
    notify(`Ticket #${ticket.id} created.`);
    return;
  }
  if (!current || !visible(current)) return;
  if (kind === "assign") return saveAssignment(users[values.operator]);
  if (kind === "comment") {
    log(current, "COMMENTED", user, { comment: values.comment });
    showDetails(current, true);
    notify("Comment added.");
    return;
  }
  const start = kind === "start";
  if (transition(current, user, start ? "IN_PROGRESS" : "RESOLVED", start ? values.startComment : values.diagnosis)) {
    editor.close();
    mobileStatus = current.status;
    renderBoard();
    showDetails(current, !start);
    notify(start ? "Work started." : `Ticket #${current.id} resolved.`);
  }
});

document.addEventListener("click", event => {
  const button = event.target.closest("button");
  const action = button?.dataset.action;
  if (!event.target.closest("#popover") && !["account", "bell"].includes(action)) closeMenu();
  if (!button) return;
  if (button.dataset.lane) {
    mobileStatus = button.dataset.lane;
    renderBoard();
    $(`[data-lane="${mobileStatus}"]`).focus();
    return;
  }
  if (button.dataset.ticket) {
    closeMenu();
    showDetails(tickets.find(item => item.id === Number(button.dataset.ticket)));
    return;
  }
  switch (action) {
    case "password": {
      const input = $("#password");
      const hidden = input.type === "password";
      input.type = hidden ? "text" : "password";
      button.setAttribute("aria-label", hidden ? "Hide password" : "Show password");
      button.innerHTML = icon(hidden ? "eye-off" : "eye");
      break;
    }
    case "logout": login(); break;
    case "account": case "bell": menu(button); break;
    case "close-menu": closeMenu(true); break;
    case "clear":
      filters = {};
      if (editor.open) editor.close();
      renderBoard();
      $("#status-filter").focus();
      break;
    case "dates":
      openEditor("filters");
      editor.querySelector('[name="from"]').focus();
      break;
    case "filters": case "create": case "assign": case "start": case "resolve": openEditor(action); break;
    case "mine": saveAssignment(user); break;
    case "choose-me": editor.querySelector("select").value = users.indexOf(user); break;
    case "cancel": editor.close(); break;
    case "close": drawer.close(); break;
  }
});

editor.addEventListener("close", () => {
  const form = editor.querySelector('[data-form="create"]');
  if (form) $(".create-panel").append(form);
  editor.replaceChildren();
});
drawer.addEventListener("close", () => {
  if (!user) return;
  if (drawer.contains(toast)) document.body.append(toast);
  current = null;
  ($(returnCard) || $(".board h1"))?.focus({ preventScroll: true });
});
for (const dialog of [editor, drawer]) {
  dialog.addEventListener("click", event => {
    const bounds = dialog.getBoundingClientRect();
    if (event.target === dialog && (event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom)) dialog.close();
  });
}
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !drawer.open && !editor.open) closeMenu(true);
});
document.addEventListener("focusin", event => {
  if (!event.target.closest("#popover, .menus")) closeMenu();
});
compact.addEventListener("change", () => {
  if (!compact.matches && editor.querySelector('[data-form="create"]')) editor.close();
});
seed();
login();
