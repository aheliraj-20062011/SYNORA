const $ = id => document.getElementById(id);

const ADMIN_CODE = "SPS";

const STORAGE = {
  accounts: "synora_accounts",
  complaints: "synora_complaints",
  announcements: "synora_announcements",
  lost: "synora_lost",
  events: "synora_events",
  theme: "synora_theme",
  session: "synora_session",
  clubs: "synora_clubs"
};

function readData(key, fallback = []) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

function saveData(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

let accounts = readData(STORAGE.accounts);
let complaints = readData(STORAGE.complaints);
let announcements = readData(STORAGE.announcements);
let lostItems = readData(STORAGE.lost);
let events = readData(STORAGE.events);
// Club memberships are stored per username, never in one shared array.
let clubMemberships = readData(STORAGE.clubs, {});
if (Array.isArray(clubMemberships)) clubMemberships = {}; // ignore legacy shared list
function getJoinedClubs(username = currentUser?.username) {
  return username ? (Array.isArray(clubMemberships[username]) ? clubMemberships[username] : []) : [];
}
function setJoinedClubs(clubs, username = currentUser?.username) {
  if (!username) return;
  clubMemberships[username] = [...new Set(clubs)];
  saveData(STORAGE.clubs, clubMemberships);
}
function getClubMembers(club) {
  return accounts.filter(account => account.role === "student" && getJoinedClubs(account.username).includes(club));
}
function getClubNames() {
  return [...document.querySelectorAll("#clubs .module-card h3")].map(el => el.textContent.trim());
}
function renderClubCounts() {
  document.querySelectorAll("#clubs .module-card").forEach(card => {
    const name = card.querySelector("h3")?.textContent.trim();
    if (!name) return;
    let count = card.querySelector(".club-member-count");
    if (!count) {
      count = document.createElement("p");
      count.className = "club-member-count";
      card.appendChild(count);
    }
    count.textContent = `${getClubMembers(name).length} member${getClubMembers(name).length === 1 ? "" : "s"}`;
  });
}
function populateClubSelectors() {
  ["announcementClub", "eventClub"].forEach(id => {
    const select = $(id);
    if (!select) return;
    const previous = select.value;
    select.innerHTML = '<option value="">All students (no specific club)</option>' +
      getClubNames().map(name => `<option value="${escapeHTML(name)}">${escapeHTML(name)}</option>`).join("");
    if ([...select.options].some(option => option.value === previous)) select.value = previous;
  });
}

let currentUser = null;
const messageTimers = {};

function showMessage(id, text, isSuccess = false, autoClearMs = 4000) {
  const el = $(id);
  if (!el) return;
  clearTimeout(messageTimers[id]);
  el.textContent = text;
  el.classList.toggle("success", isSuccess);
  if (text && autoClearMs > 0) {
    messageTimers[id] = setTimeout(() => {
      el.textContent = "";
      el.classList.remove("success");
    }, autoClearMs);
  }
}

function formatDate(dateStr) {
  if (!dateStr) return "Not specified";
  const parsed = new Date(`${dateStr}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? dateStr : parsed.toLocaleDateString();
}

function pluralize(count, singular, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

// THEME

function setTheme(theme) {
  document.body.dataset.theme = theme;

  $("themeToggle").textContent =
    theme === "dark" ? "☀️ Light Mode" : "🌙 Dark Mode";

  localStorage.setItem(STORAGE.theme, theme);
}

setTheme(localStorage.getItem(STORAGE.theme) || "light");

$("themeToggle").addEventListener("click", () => {
  setTheme(
    document.body.dataset.theme === "dark" ? "light" : "dark"
  );
});

// AUTH TABS

function showAuthTab(tab) {
  const login = tab === "login";

  $("loginForm").classList.toggle("hidden", !login);
  $("registerForm").classList.toggle("hidden", login);

  $("loginTab").classList.toggle("active", login);
  $("registerTab").classList.toggle("active", !login);

  $("loginMessage").textContent = "";
  $("registerMessage").textContent = "";
}

$("loginTab").addEventListener("click", () => showAuthTab("login"));
$("registerTab").addEventListener("click", () => showAuthTab("register"));

// ADMIN CODE FIELD

$("registerRole").addEventListener("change", () => {
  const isAdmin = $("registerRole").value === "admin";

  $("adminCodeBox").classList.toggle("hidden", !isAdmin);
  $("adminCode").required = isAdmin;

  if (!isAdmin) {
    $("adminCode").value = "";
  }
});

// CREATE ACCOUNT

$("registerForm").addEventListener("submit", event => {
  event.preventDefault();

  const name = $("registerName").value.trim();
  const username = $("registerUsername").value.trim().toLowerCase();
  const password = $("registerPassword").value;
  const confirm = $("confirmPassword").value;
  const role = $("registerRole").value;

  $("registerMessage").classList.remove("success");

  if (username.length < 3) {
    showMessage("registerMessage", "Username must contain at least 3 characters.", false, 0);
    return;
  }

  if (password.length < 6) {
    showMessage("registerMessage", "Password must contain at least 6 characters.", false, 0);
    return;
  }

  if (password !== confirm) {
    showMessage("registerMessage", "Passwords do not match.", false, 0);
    return;
  }

  if (accounts.some(user => user.username === username)) {
    showMessage("registerMessage", "This username already exists.", false, 0);
    return;
  }

  if (role === "admin" && $("adminCode").value !== ADMIN_CODE) {
    showMessage("registerMessage", "Incorrect admin access code. Admin account not created.", false, 0);
    return;
  }

  accounts.push({
    id: Date.now(),
    name,
    username,
    password,
    role
  });

  saveData(STORAGE.accounts, accounts);

  showMessage(
    "registerMessage",
    `${role === "admin" ? "Admin" : "Student"} account created successfully! You can now log in.`,
    true,
    5000
  );

  $("registerForm").reset();
  $("adminCodeBox").classList.add("hidden");
});

// LOGIN

$("loginForm").addEventListener("submit", event => {
  event.preventDefault();

  const username = $("loginUsername").value.trim().toLowerCase();
  const password = $("loginPassword").value;

  const account = accounts.find(user =>
    user.username === username &&
    user.password === password
  );

  if (!account) {
    $("loginMessage").textContent =
      "Incorrect username or password.";
    return;
  }

  currentUser = account;
  localStorage.setItem(STORAGE.session, account.username);
  openApp();
});

// OPEN DASHBOARD

function openApp() {
  $("authScreen").classList.add("hidden");
  $("app").classList.remove("hidden");

  $("welcomeText").textContent = `Welcome, ${currentUser.name}`;
  $("sidebarName").textContent = currentUser.name;
  $("sidebarRole").textContent = currentUser.role.toUpperCase();

  $("userAvatar").textContent =
    currentUser.name.charAt(0).toUpperCase();

  $("dashboardGreeting").textContent =
    `Hello, ${currentUser.name.split(" ")[0]}!`;

  document.querySelectorAll(".admin-only").forEach(element => {
    element.classList.toggle(
      "hidden",
      currentUser.role !== "admin"
    );
  });

  renderAll();
  showPage("dashboard");
}

// LOGOUT

$("logoutBtn").addEventListener("click", () => {
  if (!confirm("Are you sure you want to log out of SYNORA?")) {
    return;
  }

  currentUser = null;
  localStorage.removeItem(STORAGE.session);

  $("app").classList.add("hidden");
  $("authScreen").classList.remove("hidden");

  $("loginForm").reset();
  $("registerForm").reset();

  $("adminCode").value = "";
  $("adminCodeBox").classList.add("hidden");

  $("loginMessage").textContent = "";
  $("registerMessage").textContent = "";

  showAuthTab("login");
});

// PAGE NAVIGATION

function showPage(page) {
  if (!currentUser) return;

  const selected = $(page);
  if (!selected) return;

  if (
    selected.classList.contains("admin-only") &&
    currentUser.role !== "admin"
  ) {
    return;
  }

  document.querySelectorAll(".page").forEach(section => {
    section.classList.remove("active");
  });

  selected.classList.add("active");

  document.querySelectorAll(".nav-btn").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.page === page
    );
  });

  ["complaintMessage", "lostMessage", "announcementMessage", "eventMessage"].forEach(id => {
    showMessage(id, "", false, 0);
  });

  const sidebar = document.querySelector(".sidebar");
  const mobileBtn = $("mobileMenuBtn");
  if (sidebar && mobileBtn) {
    sidebar.classList.remove("open");
    mobileBtn.setAttribute("aria-expanded", "false");
  }
}

if ($("mobileMenuBtn")) {
  $("mobileMenuBtn").addEventListener("click", () => {
    const sidebar = document.querySelector(".sidebar");
    const isOpen = sidebar.classList.toggle("open");
    $("mobileMenuBtn").setAttribute("aria-expanded", String(isOpen));
  });
}

document.querySelectorAll(".nav-btn").forEach(button => {
  button.addEventListener("click", () => {
    showPage(button.dataset.page);
  });
});

document.querySelectorAll("[data-jump]").forEach(button => {
  button.addEventListener("click", () => {
    showPage(button.dataset.jump);
  });
});

document.querySelectorAll(".chip-btn[data-prompt]").forEach(chip => {
  chip.addEventListener("click", () => {
    if (!currentUser) return;
    const question = chip.dataset.prompt;
    addChatMessage(question, "user-message");
    addChatMessage(getAIResponse(question), "bot-message");
  });
});

function statusClass(status) {
  const s = String(status || "").toLowerCase();
  if (s === "pending") return "status-pending";
  if (s === "in progress") return "status-progress";
  if (s === "resolved" || s === "found") return "status-resolved";
  if (s === "lost") return "status-lost";
  return "";
}

// COMPLAINTS

$("complaintForm").addEventListener("submit", event => {
  event.preventDefault();

  if (!currentUser) return;

  complaints.push({
    id: Date.now(),
    user: currentUser.name,
    username: currentUser.username,
    title: $("complaintTitle").value.trim(),
    category: $("complaintCategory").value,
    description: $("complaintDescription").value.trim(),
    status: "Pending",
    date: new Date().toLocaleDateString()
  });

  saveData(STORAGE.complaints, complaints);

  $("complaintForm").reset();
  showMessage("complaintMessage", "Complaint submitted successfully!", true);

  renderAll();
});

function renderComplaints() {
  const visibleComplaints = currentUser?.role === "admin"
    ? complaints
    : complaints.filter(item => item.username === currentUser?.username);

  $("complaintList").innerHTML = visibleComplaints.map(item => `
    <article class="record">
      <h3>${escapeHTML(item.title)}</h3>
      <p>${escapeHTML(item.description)}</p>
      <p>Category: ${escapeHTML(item.category)}</p>
      <p>Submitted by: ${escapeHTML(item.user)}</p>
      <span class="status ${statusClass(item.status)}">${escapeHTML(item.status)}</span>
    </article>
  `).join("") || "<p>No complaints submitted yet.</p>";

  $("adminComplaintList").innerHTML = complaints.map(item => `
    <article class="record">
      <h3>${escapeHTML(item.title)}</h3>
      <p>${escapeHTML(item.description)}</p>
      <p>By: ${escapeHTML(item.user)}</p>
      <span class="status ${statusClass(item.status)}">${escapeHTML(item.status)}</span>

      <div class="record-actions">
        <button data-status="In Progress" data-id="${item.id}">
          In Progress
        </button>
        <button data-status="Resolved" data-id="${item.id}">
          Resolved
        </button>
      </div>
    </article>
  `).join("") || "<p>No complaints available.</p>";

  $("adminComplaintList").querySelectorAll("[data-status]").forEach(button => {
    button.addEventListener("click", () => {
      if (currentUser?.role !== "admin") return;

      const item = complaints.find(c =>
        c.id === Number(button.dataset.id)
      );

      if (!item) return;

      item.status = button.dataset.status;
      saveData(STORAGE.complaints, complaints);
      renderAll();
    });
  });
}

// LOST AND FOUND

$("lostForm").addEventListener("submit", event => {
  event.preventDefault();

  if (!currentUser || currentUser.role !== "admin") {
    alert("Only administrators can publish Lost & Found items.");
    return;
  }

  const title = $("lostTitle").value.trim();
  const description = $("lostDescription").value.trim();

  if (!title || !description) return;

  lostItems.push({
    id: Date.now(),
    title,
    description,
    status: $("lostStatus").value,
    user: currentUser.name,
    date: new Date().toLocaleDateString()
  });

  saveData(STORAGE.lost, lostItems);

  $("lostForm").reset();
  renderAll();

  showMessage("lostMessage", "Lost & Found item published successfully!", true);
});

function renderLost() {
  $("lostList").innerHTML = lostItems.map(item => `
    <article class="record">
      <h3>${escapeHTML(item.title)}</h3>
      <p>${escapeHTML(item.description)}</p>
      <p>Posted by administration: ${escapeHTML(item.user)}</p>
      <p>Date: ${escapeHTML(item.date || "Not specified")}</p>
      <span class="status ${statusClass(item.status)}">${escapeHTML(item.status)}</span>

      ${
        currentUser?.role === "admin"
          ? `<div class="record-actions">
               <button class="btn-danger" data-delete-lost="${item.id}">Delete Post</button>
             </div>`
          : ""
      }
    </article>
  `).join("") || "<p>No Lost & Found posts available yet.</p>";

  $("lostList").querySelectorAll("[data-delete-lost]").forEach(button => {
    button.addEventListener("click", () => {
      if (currentUser?.role !== "admin") return;
      if (!confirm("Are you sure you want to delete this Lost & Found post?")) return;

      lostItems = lostItems.filter(item =>
        item.id !== Number(button.dataset.deleteLost)
      );

      saveData(STORAGE.lost, lostItems);
      renderAll();
    });
  });
}

// ANNOUNCEMENTS

$("announcementForm").addEventListener("submit", event => {
  event.preventDefault();

  if (currentUser?.role !== "admin") return;

  announcements.unshift({
    id: Date.now(),
    title: $("announcementTitle").value.trim(),
    text: $("announcementText").value.trim(),
    club: $("announcementClub")?.value || "",
    date: new Date().toLocaleDateString()
  });

  saveData(STORAGE.announcements, announcements);
  $("announcementForm").reset();
  showMessage("announcementMessage", "Announcement published!", true);
  renderAll();
});

function renderAnnouncements() {
  $("announcementList").innerHTML =
    announcements.map(item => `
      <article class="record">
        <h3>${escapeHTML(item.title)}</h3>
        <p>${escapeHTML(item.text)}</p>
        <small>${escapeHTML(item.date)}</small>\n        ${item.club ? `<p class="club-tag">Club: ${escapeHTML(item.club)}</p>` : ""}
        ${
          currentUser?.role === "admin"
            ? `<div class="record-actions">
                 <button class="btn-danger" data-delete-announcement="${item.id}">Delete</button>
               </div>`
            : ""
        }
      </article>
    `).join("") || "<p>No announcements yet.</p>";

  $("announcementList").querySelectorAll("[data-delete-announcement]").forEach(button => {
    button.addEventListener("click", () => {
      if (currentUser?.role !== "admin") return;
      if (!confirm("Delete this announcement?")) return;
      announcements = announcements.filter(a => a.id !== Number(button.dataset.deleteAnnouncement));
      saveData(STORAGE.announcements, announcements);
      renderAll();
    });
  });

  $("dashboardAnnouncements").innerHTML =
    announcements.slice(0, 3).map(item => `
      <article class="record">
        <h3>${escapeHTML(item.title)}</h3>
        <p>${escapeHTML(item.text)}</p>
      </article>
    `).join("") || "<p>No announcements yet.</p>";
}

// EVENTS

// Open the browser's interactive date calendar from the calendar button.
$("openEventCalendar").addEventListener("click", () => {
  const dateInput = $("eventDate");
  if (typeof dateInput.showPicker === "function") {
    try {
      dateInput.showPicker();
      return;
    } catch (error) {
      // Fall back for browsers that do not allow showPicker().
    }
  }
  dateInput.focus();
  dateInput.click();
});

$("eventForm").addEventListener("submit", event => {
  event.preventDefault();
  if (currentUser?.role !== "admin") return;

  const title = $("eventTitle").value.trim();
  const date = $("eventDate").value;
  const description = $("eventDescription").value.trim();

  if (!title || !date || !description) {
    showMessage("eventMessage", "Please enter the event name, date, and description.");
    return;
  }

  events.push({ id: Date.now(), title, date, description, club: $("eventClub")?.value || "" });
  saveData(STORAGE.events, events);
  $("eventForm").reset();
  showMessage("eventMessage", "School event added!", true);
  renderAll();
});

function renderEvents() {
  $("eventList").innerHTML = events.map(item => `
    <article class="record">
      <h3>${escapeHTML(item.title)}</h3>
      <p>${escapeHTML(item.description)}</p>
      ${item.club ? `<p class="club-tag">Club: ${escapeHTML(item.club)}</p>` : ""}
      <span class="status">${escapeHTML(formatDate(item.date))}</span>
      ${
        currentUser?.role === "admin"
          ? `<div class="record-actions">
               <button class="btn-danger" data-delete-event="${item.id}">Delete Event</button>
             </div>`
          : ""
      }
    </article>
  `).join("") || "<p>No upcoming events yet.</p>";

  $("eventList").querySelectorAll("[data-delete-event]").forEach(button => {
    button.addEventListener("click", () => {
      if (currentUser?.role !== "admin") return;
      if (!confirm("Delete this event?")) return;
      events = events.filter(ev => ev.id !== Number(button.dataset.deleteEvent));
      saveData(STORAGE.events, events);
      renderAll();
    });
  });
}

// SYNORA INTELLIGENCE

$("chatForm").addEventListener("submit", event => {
  event.preventDefault();

  if (!currentUser) return;

  const question = $("chatInput").value.trim();
  if (!question) return;

  addChatMessage(question, "user-message");
  addChatMessage(getAIResponse(question), "bot-message");

  $("chatInput").value = "";
});

function addChatMessage(message, className) {
  const div = document.createElement("div");
  div.className = className;
  div.textContent = message;

  $("chatMessages").appendChild(div);
  $("chatMessages").scrollTop = $("chatMessages").scrollHeight;
}

function getAIResponse(question) {
  const q = question.toLowerCase();

  if (q.includes("announcement")) {
    return announcements.length
      ? `There ${announcements.length === 1 ? "is" : "are"} ${pluralize(announcements.length, "announcement")}. Latest: ${announcements[0].title}`
      : "There are no announcements at the moment.";
  }

  if (q.includes("complaint")) {
    return `There ${complaints.length === 1 ? "is" : "are"} ${pluralize(complaints.length, "complaint")} recorded.`;
  }

  if (q.includes("event")) {
    return events.length
      ? `There ${events.length === 1 ? "is" : "are"} ${pluralize(events.length, "school event")} listed. Next up: ${events[0].title} (${formatDate(events[0].date)}).`
      : "There are no events listed yet.";
  }

  if (q.includes("lost") || q.includes("found")) {
    return lostItems.length
      ? `There ${lostItems.length === 1 ? "is" : "are"} ${pluralize(lostItems.length, "Lost & Found post")}. Latest: ${lostItems[0].title} (${lostItems[0].status}).`
      : "There are no Lost & Found posts at the moment.";
  }

  if (q.includes("resource") || q.includes("study")) {
    return "Visit Learning Resources to explore study materials, mathematics, science and general knowledge.";
  }

  if (q.includes("hello") || q.includes("hi")) {
    return `Hello ${currentUser.name}! How can I help you?`;
  }

  if (q.includes("help")) {
    return "Ask me about announcements, complaints, events, resources or Lost & Found.";
  }

  return "I am SYNORA Intelligence, your school information assistant. Try asking about announcements, complaints, events, resources or Lost & Found.";
}

// ADMIN ACCOUNTS

function renderAccounts() {
  if (!currentUser || currentUser.role !== "admin") {
    $("accountList").innerHTML = "<p>Administrator access is required to manage accounts.</p>";
    return;
  }

  $("accountList").innerHTML = accounts.map(account => {
    const isCurrentAccount = account.username === currentUser.username;
    const nextRole = account.role === "admin" ? "student" : "admin";
    return `
      <article class="record account-record">
        <div class="account-details">
          <h3>${escapeHTML(account.name)}</h3>
          <p>Username: ${escapeHTML(account.username)}</p>
          <span class="status">${escapeHTML(account.role)}</span>
          ${isCurrentAccount ? '<span class="account-self-note">Your current account</span>' : ""}
        </div>
        ${!isCurrentAccount ? `
          <div class="record-actions">
            <button type="button" data-toggle-role="${account.id}">Change to ${nextRole === "admin" ? "Admin" : "Student"}</button>
            <button type="button" class="btn-danger" data-delete-account="${account.id}">Unregister Account</button>
          </div>
        ` : ""}
      </article>
    `;
  }).join("") || "<p>No accounts found.</p>";

  $("accountList").querySelectorAll("[data-toggle-role]").forEach(button => {
    button.addEventListener("click", () => {
      if (currentUser?.role !== "admin") return;
      const target = accounts.find(a => a.id === Number(button.dataset.toggleRole));
      if (!target || target.username === currentUser.username) return;

      const nextRole = target.role === "admin" ? "student" : "admin";
      if (!confirm(`Change ${target.username}'s account role to ${nextRole}?`)) return;

      const adminCount = accounts.filter(a => a.role === "admin").length;
      if (target.role === "admin" && adminCount <= 1) {
        alert("You cannot demote the last administrator account.");
        return;
      }

      target.role = nextRole;
      saveData(STORAGE.accounts, accounts);
      renderAll();
    });
  });

  $("accountList").querySelectorAll("[data-delete-account]").forEach(button => {
    button.addEventListener("click", () => {
      if (currentUser?.role !== "admin") return;
      const target = accounts.find(a => a.id === Number(button.dataset.deleteAccount));
      if (!target || target.username === currentUser.username) return;
      if (!confirm(`Unregister "${target.username}"? This permanently removes the account from this browser's SYNORA data.`)) return;

      const adminCount = accounts.filter(a => a.role === "admin").length;
      if (target.role === "admin" && adminCount <= 1) {
        alert("You cannot unregister the last administrator account.");
        return;
      }

      accounts = accounts.filter(a => a.id !== target.id);
      saveData(STORAGE.accounts, accounts);
      renderAll();
    });
  });
}

// INTERACTIVE RESOURCE & CLUB MODAL

function openModuleModal(card) {
  const title = card.querySelector("h3")?.textContent || "Details";
  const desc = card.querySelector("p")?.textContent || "";
  const icon = card.querySelector(".module-icon")?.textContent || "📘";
  const tag = card.querySelector(".module-tag")?.textContent || "Module";
  const isClub = Boolean(card.closest("#clubs"));

  $("modalIcon").textContent = icon;
  $("modalTag").textContent = tag;
  $("modalTitle").textContent = title;
  $("modalBody").textContent = isClub
    ? `${desc} Join ${title} to receive club updates and participate in upcoming school activities.`
    : `${desc} Use this hub to review class notes, practice exercises, and prepare for upcoming assessments.`;

  const actions = $("modalActions");
  actions.innerHTML = "";

  if (isClub) {
    const isJoined = getJoinedClubs().includes(title);
    const joinBtn = document.createElement("button");
    joinBtn.type = "button";
    joinBtn.className = "primary-btn";
    joinBtn.textContent = isJoined ? "Joined ✓ (Leave Club)" : "Join Club";
    joinBtn.addEventListener("click", () => {
      let updated = getJoinedClubs();
      updated = updated.includes(title)
        ? updated.filter(c => c !== title)
        : [...updated, title];
      setJoinedClubs(updated);
      joinBtn.textContent = updated.includes(title) ? "Joined ✓ (Leave Club)" : "Join Club";
      renderClubCounts();
      renderClubMemberDetails(title);
    });
    actions.appendChild(joinBtn);
  } else {
    const askBtn = document.createElement("button");
    askBtn.type = "button";
    askBtn.className = "primary-btn";
    askBtn.textContent = "Ask SYNORA AI";
    askBtn.addEventListener("click", () => {
      closeModal();
      showPage("assistant");
    });
    actions.appendChild(askBtn);
  }

  $("detailModal").classList.remove("hidden");
}

function renderClubMemberDetails(title) {
  const members = getClubMembers(title);
  const detail = $("clubMemberDetails");
  if (!detail) return;
  detail.innerHTML = `<p><strong>${members.length} member${members.length === 1 ? "" : "s"}</strong></p>` +
    (currentUser?.role === "admin"
      ? (members.length ? `<p>Members: ${members.map(member => escapeHTML(member.name)).join(", ")}</p>` : "<p>No students have joined yet.</p>")
      : "<p>Member names are visible to administrators only.</p>");
}

function closeModal() {
  $("detailModal").classList.add("hidden");
}

document.querySelectorAll(".module-card").forEach(card => {
  card.addEventListener("click", () => openModuleModal(card));
});

$("modalCloseBtn").addEventListener("click", closeModal);
$("detailModal").addEventListener("click", event => {
  if (event.target === $("detailModal")) closeModal();
});

// DASHBOARD

function animateStat(element, target) {
  const start = Number(element.textContent) || 0;
  if (start === target) {
    element.textContent = target;
    return;
  }
  const duration = 380;
  const startTime = performance.now();
  function tick(now) {
    const progress = Math.min((now - startTime) / duration, 1);
    const eased = 1 - Math.pow(1 - progress, 3);
    element.textContent = Math.round(start + (target - start) * eased);
    if (progress < 1) requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

function renderDashboard() {
  animateStat($("totalComplaints"), complaints.length);
  animateStat($("totalAnnouncements"), announcements.length);
  animateStat($("totalLost"), lostItems.length);
  animateStat($("totalEvents"), events.length);
}

// RENDER ALL

function renderAll() {
  renderDashboard();
  renderComplaints();
  renderLost();
  renderAnnouncements();
  renderEvents();
  renderAccounts();
}

// SAFE TEXT DISPLAY

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[character]);
}

// INITIAL SETUP

const savedUsername = localStorage.getItem(STORAGE.session);
const savedAccount = savedUsername
  ? accounts.find(user => user.username === savedUsername)
  : null;

if (savedAccount) {
  currentUser = savedAccount;
  openApp();
} else {
  showAuthTab("login");
}