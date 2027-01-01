const API_BASE_URL = "https://synora-backend-ycve.onrender.com";
const $ = id => document.getElementById(id);

const ADMIN_CODE = "SPS";

const STORAGE = {
  accounts: "synora_accounts",
  complaints: "synora_complaints",
  announcements: "synora_announcements",
  lost: "synora_lost",
  events: "synora_events",
  suggestions: "synora_suggestions",
  achievements: "synora_achievements",
  theme: "synora_theme",
  session: "synora_session",
  clubs: "synora_clubs",
  timetable: "synora_timetable"
};
// ==========================================
// SYNORA CLUBS & EVENTS API
// ==========================================

async function synoraAPI(endpoint, method = "GET", body = null) {
    const token = localStorage.getItem("synora_access_token");

    const options = {
        method,
        headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${token}`
        }
    };

    if (body !== null) {
        options.body = JSON.stringify(body);
    }

    const response = await fetch(
        `${API_BASE_URL}${endpoint}`,
        options
    );

    const result = await response.json();

    if (!response.ok) {
        throw new Error(result.error || "Something went wrong.");
    }

    return result;
}

// ==========================================
// SYNORA ATTENDANCE SYSTEM - ADMIN
// ==========================================

let attendanceStudents = [];

function getLocalDateString() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
}


// LOAD STUDENTS AND EXISTING ATTENDANCE

async function loadAdminAttendanceStudents() {
    if (currentUser?.role !== "admin") return;

    const className = $("attendanceClass")?.value || "9";
    const section = $("attendanceSection")?.value || "E";
    const dateInput = $("attendanceDate");

    if (!dateInput) return;

    if (!dateInput.value) {
        dateInput.value = getLocalDateString();
    }

    const date = dateInput.value;
    const container = $("adminAttendanceList");
    const message = $("adminAttendanceMessage");

    if (!container) return;

    container.innerHTML = "<p>Loading students...</p>";
    if (message) message.textContent = "";

    try {
        const result = await synoraAPI(
            `/api/attendance/students?class_name=${encodeURIComponent(className)}&section=${encodeURIComponent(section)}&date=${encodeURIComponent(date)}`
        );

        attendanceStudents = result.students || [];

        renderAdminAttendanceList();

    } catch (error) {
        console.error("Attendance loading error:", error);
        container.innerHTML = `<p>${escapeHTML(error.message)}</p>`;
        updateAttendanceCounts();
    }
}


// RENDER STUDENT LIST

function renderAdminAttendanceList() {
    const container = $("adminAttendanceList");

    if (!container) return;

    if (attendanceStudents.length === 0) {
        container.innerHTML = `
            <p>No registered students found in this class and section.</p>
        `;

        updateAttendanceCounts();
        return;
    }

    container.innerHTML = attendanceStudents.map((student, index) => `
        <article class="record attendance-student-row"
                 data-student-id="${escapeHTML(student.id)}">

            <div>
                <strong>${index + 1}. ${escapeHTML(student.student_name || "Student")}</strong>

                <p>
                    Roll No: ${escapeHTML(student.roll_number || "N/A")}
                    |
                    House: ${escapeHTML(student.house || "Not assigned")}
                </p>
            </div>

            <select
                class="attendance-status-select"
                data-student-id="${escapeHTML(student.id)}"
                aria-label="Attendance status for ${escapeHTML(student.student_name || "student")}">

                <option value="" ${!student.status ? "selected" : ""}>
                    Select Status
                </option>

                <option value="present" ${student.status === "present" ? "selected" : ""}>
                    Present
                </option>

                <option value="absent" ${student.status === "absent" ? "selected" : ""}>
                    Absent
                </option>

            </select>

        </article>
    `).join("");

    updateAttendanceCounts();
}


// UPDATE ATTENDANCE COUNTS

function updateAttendanceCounts() {
    const selects = document.querySelectorAll(
        ".attendance-status-select"
    );

    let present = 0;
    let absent = 0;

    selects.forEach(select => {
        if (select.value === "present") present++;
        if (select.value === "absent") absent++;
    });

    if ($("attendanceTotalStudents")) {
        $("attendanceTotalStudents").textContent =
            attendanceStudents.length;
    }

    if ($("attendancePresentCount")) {
        $("attendancePresentCount").textContent = present;
    }

    if ($("attendanceAbsentCount")) {
        $("attendanceAbsentCount").textContent = absent;
    }
}


// UPDATE COUNTS WHEN STATUS CHANGES

$("adminAttendanceList")?.addEventListener("change", event => {
    if (event.target.matches(".attendance-status-select")) {
        updateAttendanceCounts();
    }
});


// MARK ALL PRESENT

$("markAllPresentBtn")?.addEventListener("click", () => {
    document.querySelectorAll(".attendance-status-select")
        .forEach(select => {
            select.value = "present";
        });

    updateAttendanceCounts();
});


// CLEAR ALL

$("clearAttendanceBtn")?.addEventListener("click", () => {
    document.querySelectorAll(".attendance-status-select")
        .forEach(select => {
            select.value = "";
        });

    updateAttendanceCounts();
});


// SAVE ATTENDANCE TO SUPABASE

$("saveAttendanceBtn")?.addEventListener("click", async () => {
    if (currentUser?.role !== "admin") return;

    const className = $("attendanceClass")?.value || "9";
    const section = $("attendanceSection")?.value || "E";
    const date = $("attendanceDate")?.value;
    const message = $("adminAttendanceMessage");
    const saveButton = $("saveAttendanceBtn");

    if (!date) {
        if (message) message.textContent = "Please select an attendance date.";
        return;
    }

    const selects = document.querySelectorAll(
        ".attendance-status-select"
    );

    if (selects.length === 0) {
        if (message) message.textContent = "No students available to mark.";
        return;
    }

    const attendance = [];

    for (const select of selects) {
        if (!select.value) {
            if (message) {
                message.textContent = "Please select Present or Absent for every student.";
            }

            select.focus();
            return;
        }

        attendance.push({
            student_id: select.dataset.studentId,
            status: select.value
        });
    }

    saveButton.disabled = true;
    if (message) message.textContent = "Saving attendance...";

    try {
        const result = await synoraAPI(
            "/api/attendance/mark",
            "POST",
            {
                attendance_date: date,
                class_name: className,
                section: section,
                attendance: attendance
            }
        );

        if (message) {
            message.textContent =
                `${result.message} (${result.saved_count} records saved)`;
        }

        await loadAdminAttendanceStudents();

        if (message) {
            message.textContent =
                `${result.message} (${result.saved_count} records saved)`;
        }

    } catch (error) {
        console.error("Attendance save error:", error);

        if (message) {
            message.textContent = error.message;
        }

    } finally {
        saveButton.disabled = false;
    }
});


// RELOAD WHEN CLASS, SECTION OR DATE CHANGES

$("attendanceClass")?.addEventListener("change", loadAdminAttendanceStudents);
$("attendanceSection")?.addEventListener("change", loadAdminAttendanceStudents);
$("attendanceDate")?.addEventListener("change", loadAdminAttendanceStudents);


// INITIAL DATE

if ($("attendanceDate") && !$("attendanceDate").value) {
    $("attendanceDate").value = getLocalDateString();
}

// SYNORA SCHOOL HOUSES

const SYNORA_HOUSES = [
  {
    value: "Saket",
    label: "Green / Saket",
    color: "#16a34a",
    keys: ["green", "saket"]
  },
  {
    value: "Nalanda",
    label: "Red / Nalanda",
    color: "#ef4444",
    keys: ["red", "nalanda"]
  },
  {
    value: "Vikramshila",
    label: "Blue / Vikramshila",
    color: "#3b82f6",
    keys: ["blue", "vikramshila"]
  },
  {
    value: "Takshashila",
    label: "Yellow / Takshashila",
    color: "#eab308",
    keys: ["yellow", "takshashila"]
  }
];

function findSynoraHouse(value) {
  const text = String(value || "").toLowerCase();

  return SYNORA_HOUSES.find(house =>
    house.keys.some(key => text.includes(key))
  ) || null;
}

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
let suggestions = readData(STORAGE.suggestions);
let achievements = readData(STORAGE.achievements);
let timetable = {};
// EVENT REGISTRATIONS
let eventRegistrations = [];

// STUDENT EVENT REGISTRATION
function registerForEvent(eventId) {
  if (!currentUser) {
    alert("Please login first.");
    return;
  }

  if (currentUser.role !== "student") {
    alert("Only students can register for events.");
    return;
  }

  const alreadyRegistered = eventRegistrations.some(registration =>
    registration.eventId === eventId &&
    registration.username === currentUser.username
  );

  if (alreadyRegistered) {
    alert("You have already registered for this event!");
    return;
  }

  const selectedEvent = events.find(event => event.id === eventId);

  if (!selectedEvent) {
    alert("Event not found.");
    return;
  }

  eventRegistrations.push({
    id: Date.now(),
    eventId: eventId,
    eventTitle: selectedEvent.title,
    studentName: currentUser.name,
    username: currentUser.username,
    registeredAt: new Date().toLocaleString()
  });

  saveEventRegistrations();

  alert("Successfully registered for " + selectedEvent.title + "!");

  renderAll();
}

// MY EVENT REGISTRATIONS
function renderMyEventRegistrations() {
  const container = $("myEventRegistrations");

  if (!container) return;

  if (!currentUser || currentUser.role !== "student") {
    container.innerHTML = "<p>Login as a student to view your registrations.</p>";
    return;
  }

  const myRegistrations = eventRegistrations.filter(
    registration => registration.username === currentUser.username
  );

  if (myRegistrations.length === 0) {
    container.innerHTML = "<p>You have not registered for any events yet.</p>";
    return;
  }

  container.innerHTML = myRegistrations.map(registration => `
    <div class="registration-item">
      <h3>${registration.eventTitle}</h3>
      <p>Registered by: ${registration.studentName}</p>
      <p>Registration date: ${registration.registeredAt}</p>
      <span class="registration-status">Registered ✓</span>
    </div>
  `).join("");
}

// ADMIN REGISTRATION RECORDS
function renderAdminEventRegistrations() {
  const container = $("adminEventRegistrations");

  if (!container) return;

  if (!currentUser || currentUser.role !== "admin") {
    container.innerHTML = "<p>Administrator access required.</p>";
    return;
  }

  if (eventRegistrations.length === 0) {
    container.innerHTML = "<p>No event registrations yet.</p>";
    return;
  }

  container.innerHTML = eventRegistrations.map(registration => `
    <div class="registration-item">
      <h3>${registration.eventTitle}</h3>
      <p>Student: ${registration.studentName}</p>
      <p>Username: ${registration.username}</p>
      <p>Registered: ${registration.registeredAt}</p>
    </div>
  `).join("");
}
const DEFAULT_TIMETABLE = {
  Monday: [
    "Computer", "Hindi", "Sanskrit", "Geography",
    "Mathematics 1", "History", "Civics"
  ],
  Tuesday: [
    "English 2", "Computer", "Physical Education", "Civics",
    "Chemistry", "History", "Mathematics 2"
  ],
  Wednesday: [
    "English 2", "Sanskrit", "Hindi", "Physics",
    "Mathematics 1", "Mathematics 2", "Biology"
  ],
  Thursday: [
    "Robotics", "Robotics", "History", "Chemistry",
    "Biology", "English 1", "Mathematics 1"
  ],
  Friday: [
    "Mathematics 2", "Geography", "Sanskrit", "English 1",
    "Physical Education", "Chemistry", "Physics"
  ],
  Saturday: [
    "English 1", "English 2", "Physics", "Civics",
    "Geography", "Biology", "Hindi"
  ]
};

if (!timetable || Object.keys(timetable).length === 0) {
  timetable = JSON.parse(JSON.stringify(DEFAULT_TIMETABLE));
  saveData(STORAGE.timetable, timetable);
}


const timetableDays = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday"
];

let selectedTimetableDay = (() => {
  const today = new Date().toLocaleDateString("en-US", {
    weekday: "long"
  });

  return timetableDays.includes(today) ? today : "Monday";
})();



function renderTimetable() {
  const container = $("timetableDisplay");
  if (!container) return;

  if (!timetableDays.includes(selectedTimetableDay)) {
    selectedTimetableDay = "Monday";
  }

  const subjects = timetable[selectedTimetableDay] || [];

  const periodTimes = [
    ["07:45", "08:25"],
    ["08:25", "09:05"],
    ["09:05", "09:45"],
    ["09:45", "10:25"],
    ["10:45", "11:25"],
    ["11:25", "12:05"],
    ["12:05", "12:45"]
  ];

  const formatTime = time => {
    if (!time) return "";
    const [hours, minutes] = time.split(":");
    const h = Number(hours);
    return `${h % 12 || 12}:${minutes} ${h >= 12 ? "PM" : "AM"}`;
  };

  const escapeHTML = value =>
    String(value).replace(/[&<>"']/g, char => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[char]);

  const dayButtons = timetableDays.map(day => `
    <button
      type="button"
      class="timetable-day-btn ${day === selectedTimetableDay ? "active" : ""}"
      data-timetable-day="${day}"
      aria-pressed="${day === selectedTimetableDay}"
    >
      ${day.slice(0, 3)}
      <small>${day}</small>
    </button>
  `).join("");

  let scheduleHTML = "";

  for (let index = 0; index < 7; index++) {
    if (index === 4) {
      scheduleHTML += `
        <div class="timetable-break">
          <span>☕</span>
          <div>
            <strong>BREAK + MEDITATION</strong>
            <small>10:25 AM – 10:45 AM</small>
          </div>
        </div>
      `;
    }

    const entry = subjects[index];
    const subject = typeof entry === "object" && entry !== null
      ? entry.subject
      : entry;

    const start = typeof entry === "object" && entry !== null
      ? entry.start
      : periodTimes[index][0];

    const end = typeof entry === "object" && entry !== null
      ? entry.end
      : periodTimes[index][1];

    scheduleHTML += `
      <div class="timetable-period">
        <div class="period-number">
          ${String(index + 1).padStart(2, "0")}
        </div>
        <div class="period-details">
          <small>PERIOD ${index + 1} · ${formatTime(start)} – ${formatTime(end)}</small>
          <h3>${escapeHTML(subject || "Not assigned")}</h3>
        </div>
        <span class="period-arrow">›</span>
      </div>
    `;
  }

  scheduleHTML += `
    <div class="timetable-break">
      <span>📒</span>
      <div>
        <strong>DIARY CHECKING</strong>
        <small>12:45 PM – 12:55 PM</small>
      </div>
    </div>

    <div class="timetable-break">
      <span>🏫</span>
      <div>
        <strong>DISPERSAL</strong>
        <small>After 12:55 PM</small>
      </div>
    </div>
  `;

  container.innerHTML = `
    <div class="timetable-overview">
      <div>
        <span class="timetable-label">WEEKLY ACADEMIC PLANNER</span>
        <h2>${selectedTimetableDay}'s Schedule</h2>
        <p>Class 9E · Your daily learning plan</p>
      </div>
      <div class="timetable-total">
        <strong>7</strong>
        <span>Periods</span>
      </div>
    </div>

    <div class="timetable-day-tabs">
      ${dayButtons}
    </div>

    <div class="timetable-schedule">
      ${scheduleHTML}
    </div>
  `;
}

// TIMETABLE DAY BUTTONS
$("timetableDisplay")?.addEventListener("click", event => {
  const button = event.target.closest("[data-timetable-day]");
  if (!button) return;

  selectedTimetableDay = button.dataset.timetableDay;
  renderTimetable();
});

// LOAD TIMETABLE FROM SERVER
async function loadTimetableFromServer() {
  try {
    const response = await fetch(`${API_BASE_URL}/api/timetable`);

    if (!response.ok) {
      throw new Error("Could not load timetable");
    }

    const result = await response.json();

    if (result.timetable) {
      timetable = result.timetable;
      renderTimetable();
    }

  } catch (error) {
    console.error("Timetable loading error:", error);
  }
}

loadTimetableFromServer();


// ADMIN TIMETABLE SAVE — SERVER DATABASE
$("timetableForm")?.addEventListener("submit", async event => {
  event.preventDefault();

  const message = $("timetableMessage");

  if (currentUser?.role !== "admin") {
    message.textContent = "Only admins can update the timetable.";
    return;
  }

  const day = $("timetableDay").value;
  const period = Number($("timetablePeriod").value);
  const subject = $("timetableSubject").value.trim();
  const start = $("timetableStart").value;
  const end = $("timetableEnd").value;
  const adminKey = $("timetableAdminKey").value;

  if (!subject || !start || !end || !adminKey) {
    message.textContent = "Please fill in all fields.";
    return;
  }

  if (start >= end) {
    message.textContent = "End time must be later than start time.";
    return;
  }

  if (!Array.isArray(timetable[day])) {
    timetable[day] = [...DEFAULT_TIMETABLE[day]];
  }

  timetable[day][period] = {
    subject,
    start,
    end
  };

  try {
    const response = await fetch(`${API_BASE_URL}/api/timetable`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        "X-Admin-Key": adminKey
      },
      body: JSON.stringify(timetable)
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Could not save timetable.");
    }

    message.textContent = "Timetable updated successfully!";
    $("timetableAdminKey").value = "";

    renderTimetable();

  } catch (error) {
    message.textContent = error.message;
    console.error("Timetable save error:", error);
  }
});


// ==========================================
// CLUBS & MEMBERSHIPS - SUPABASE
// ==========================================

let clubs = [];
let clubMemberships = new Set();
let clubActionInProgress = new Set();

function getClubId(club) {
  return String(club.id || club.club_id || "");
}

function getClubName(club) {
  return club.name || club.club_name || club.title || "Unnamed Club";
}

function getClubNames() {
  return clubs.map(getClubName);
}

function getJoinedClubs() {
  return [...clubMemberships];
}

function getClubMemberCount(club) {
  return Number(club.member_count || 0);
}

function getClubIcon(name) {
  const value = name.toLowerCase();

  if (value.includes("technology")) return "💻";
  if (value.includes("creative")) return "🎨";
  if (value.includes("environment")) return "🌱";
  if (value.includes("science")) return "🔬";
  if (value.includes("chess")) return "♟️";

  return "🏫";
}

function getClubAccent(index) {
  return ["accent-blue", "accent-pink", "accent-emerald", "accent-yellow"][index % 4];
}


// LOAD CLUBS FROM SUPABASE

async function loadClubs() {
  try {
    const result = await synoraAPI("/api/clubs");

    clubs = result.clubs || [];

    // Load current student's memberships separately.
    try {
      const membershipResult = await synoraAPI(
        "/api/clubs/my-memberships"
      );

      clubMemberships = new Set(
        (membershipResult.memberships || []).map(item =>
          String(item.club_id)
        )
      );

    } catch (membershipError) {
      console.error("Club memberships loading error:", membershipError);
      clubMemberships = new Set();
    }

    renderClubs();
    populateClubSelectors();
    renderAdminClubManagement();

  } catch (error) {
    console.error("Clubs loading error:", error);

    const clubList = $("clubList");

    if (clubList) {
      clubList.innerHTML =
        `<p>Could not load clubs: ${escapeHTML(error.message)}</p>`;
    }
  }
}


// RENDER CLUB CARDS

function renderClubs() {
  const container = $("clubList");
  if (!container) return;

  container.innerHTML = clubs.map((club, index) => {
    const id = getClubId(club);
    const name = getClubName(club);
    const description =
      club.description || club.details || "Explore activities and opportunities.";

    const joined = clubMemberships.has(id);
    const memberCount = getClubMemberCount(club);

    return `
      <article class="module-card ${getClubAccent(index)}">
        <div class="module-icon">${getClubIcon(name)}</div>

        <h3>${escapeHTML(name)}</h3>

        <p>${escapeHTML(description)}</p>

        <span class="module-tag">
          ${memberCount} ${memberCount === 1 ? "member" : "members"}
        </span>

        ${
          currentUser?.role === "student"
            ? `
              <div class="record-actions">
                <button
                  type="button"
                  class="${joined ? "btn-danger" : "btn-primary"}"
                  data-club-action="${joined ? "leave" : "join"}"
                  data-club-id="${escapeHTML(id)}"
                  ${clubActionInProgress.has(id) ? "disabled" : ""}
                >
                  ${joined ? "Leave Club" : "Join Club"}
                </button>
              </div>
            `
            : ""
        }
      </article>
    `;
  }).join("") || "<p>No clubs are available right now.</p>";
}


// JOIN / LEAVE CLUB

async function handleClubAction(button) {
  if (!currentUser || currentUser.role !== "student") return;

  const clubId = button.dataset.clubId;
  const action = button.dataset.clubAction;

  if (!clubId || clubActionInProgress.has(clubId)) return;

  clubActionInProgress.add(clubId);
  button.disabled = true;

  try {
    if (action === "join") {
      await synoraAPI(
        `/api/clubs/${encodeURIComponent(clubId)}/join`,
        "POST"
      );
    } else if (action === "leave") {
      await synoraAPI(
        `/api/clubs/${encodeURIComponent(clubId)}/leave`,
        "DELETE"
      );
    }

    await loadClubs();

    showMessage(
      "eventMessage",
      action === "join"
        ? "You joined the club successfully!"
        : "You left the club successfully.",
      true
    );

  } catch (error) {
    console.error("Club membership error:", error);
    alert(error.message || "Could not update club membership.");
  } finally {
    clubActionInProgress.delete(clubId);
    renderClubs();
  }
}


// CLUB BUTTON EVENTS

$("clubList")?.addEventListener("click", event => {
  const button = event.target.closest("[data-club-action]");

  if (!button) return;

  handleClubAction(button);
});


// UPDATE ANNOUNCEMENT / EVENT CLUB SELECTORS

function populateClubSelectors() {
  ["announcementClub", "eventClub"].forEach(id => {
    const select = $(id);
    if (!select) return;

    const previous = select.value;

    select.innerHTML =
      '<option value="">All students (no specific club)</option>' +
      clubs.map(club => {
        const name = getClubName(club);

        return `
          <option value="${escapeHTML(name)}">
            ${escapeHTML(name)}
          </option>
        `;
      }).join("");

    if ([...select.options].some(option => option.value === previous)) {
      select.value = previous;
    }
  });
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


// CREATE ACCOUNT — SUPABASE

// CREATE ACCOUNT — SUPABASE

$("registerForm").addEventListener("submit", async event => {
  event.preventDefault();

  const name = $("registerName").value.trim();
  const username = $("registerUsername").value.trim().toLowerCase();
  const password = $("registerPassword").value;
  const confirm = $("confirmPassword").value;
  const role = $("registerRole").value;

  const studentClass = $("registerClass").value.trim();
  const section = $("registerSection").value.trim();
  const rollNumber = $("registerRoll").value.trim();
  const studentHouse = $("registerHouse").value;
  const admissionNumber = $("registerAdmission").value.trim();
  const adminCode = $("adminCode").value.trim();

  $("registerMessage").classList.remove("success");

  if (!name || !username || !password || !confirm || !role) {
    showMessage("registerMessage", "Please fill in all required fields.", false, 0);
    return;
  }

  if (!/^[a-z0-9_]{3,30}$/.test(username)) {
    showMessage("registerMessage", "Username must contain 3–30 letters, numbers or underscores.", false, 0);
    return;
  }

  if (password.length < 8) {
    showMessage("registerMessage", "Password must contain at least 8 characters.", false, 0);
    return;
  }

  if (password !== confirm) {
    showMessage("registerMessage", "Passwords do not match.", false, 0);
    return;
  }

  if (role === "student") {
    if (!admissionNumber || !studentClass || !section || !rollNumber || !studentHouse) {
      showMessage("registerMessage", "Please fill in all student details.", false, 0);
      return;
    }
  } else if (role === "admin") {
    if (!adminCode) {
      showMessage("registerMessage", "Please enter the Admin Access Code.", false, 0);
      return;
    }
  } else {
    showMessage("registerMessage", "Invalid account type.", false, 0);
    return;
  }

  const submitButton = $("registerForm").querySelector('[type="submit"]');

  if (submitButton) submitButton.disabled = true;

  showMessage("registerMessage", "Creating your account...", false, 0);

  try {
    const isAdmin = role === "admin";

    const endpoint = isAdmin
      ? "/api/auth/register-admin"
      : "/api/auth/register";

    const accountData = isAdmin
      ? {
          name,
          username,
          password,
          adminCode
        }
      : {
          name,
          username,
          password,
          admissionNumber,
          class: studentClass,
          section,
          rollNumber,
          house: studentHouse
        };

    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(accountData)
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Registration failed.");
    }

    showMessage(
      "registerMessage",
      result.message || "Account created successfully! You can now log in.",
      true,
      5000
    );

    $("registerForm").reset();
    toggleStudentRegistrationFields();

  } catch (error) {
    showMessage("registerMessage", error.message, false, 0);
    console.error("Registration error:", error);

  } finally {
    if (submitButton) submitButton.disabled = false;
  }
});
function toggleStudentRegistrationFields() {
  const role = $("registerRole").value;
  const isStudent = role === "student";
  const isAdmin = role === "admin";

  // Show and hide fields
  $("studentDetailsBox").classList.toggle("hidden", !isStudent);
  $("adminCodeBox").classList.toggle("hidden", !isAdmin);

  // Dynamic button text
  $("registerButtonText").textContent =
    isStudent ? "Create Student Account" :
    isAdmin ? "Create Admin Account" :
    "Create Account";

  // Dynamic hint
  $("accountTypeHint").textContent =
    isStudent
      ? "Register as a student to access your school dashboard."
      : isAdmin
      ? "Administrator access is restricted to authorised school administrators."
      : "Please select your account type to continue.";

  // Required fields
  $("registerAdmission").required = isStudent;
  $("registerClass").required = isStudent;
  $("registerSection").required = isStudent;
  $("registerRoll").required = isStudent;
  $("registerHouse").required = isStudent;
  $("adminCode").required = isAdmin;
}

$("registerRole").addEventListener("change", toggleStudentRegistrationFields);

toggleStudentRegistrationFields();

// LOGIN

$("loginForm").addEventListener("submit", async event => {
  event.preventDefault();

  const username = $("loginUsername").value.trim().toLowerCase();
  const password = $("loginPassword").value;

  $("loginMessage").textContent = "Logging in...";

  try {
    const response = await fetch(`${API_BASE_URL}/api/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        username: username,
        password: password
      })
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Login failed.");
    }

    const profile = result.profile;

    currentUser = {
      id: profile.id,
      name: profile.name,
      username: profile.username,
      role: profile.role,
      studentId: profile.admissionNumber || "",
      studentClass: profile.class_name || "",
      section: profile.section || "",
      rollNumber: profile.roll_number || "",
      house: profile.house || ""
    };

    localStorage.setItem(STORAGE.session, username);
    localStorage.setItem("synora_access_token", result.access_token);

    $("loginMessage").textContent = "Login successful!";

  openApp();

loadComplaints();
loadLostReports();
loadSuggestions();
loadAchievements();
await loadAnnouncements();
await loadClubs();
await loadEvents();

  } catch (error) {
    console.error("Supabase login error:", error);

    $("loginMessage").textContent = error.message;
  }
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
  document.querySelectorAll(".student-only").forEach(element => {
  element.classList.toggle(
    "hidden",
    currentUser.role !== "student"
  );
});

  renderAll();
  showPage("dashboard");
  if (currentUser.role === "admin") {
  loadRegisteredAccounts();
}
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
// MESSAGE DISPLAY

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
  if (
  selected.classList.contains("student-only") &&
  currentUser.role !== "student"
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



function statusClass(status) {
  const s = String(status || "").toLowerCase();
  if (s === "pending") return "status-pending";
  if (s === "in progress") return "status-progress";
  if (s === "resolved" || s === "found" || s === "returned") return "status-resolved";
  if (s === "lost") return "status-lost";
  return "";
}

// COMPLAINTS


// ==========================================
// COMPLAINTS - SUPABASE CONNECTION
// ==========================================

async function loadComplaints() {
  try {
    const token = localStorage.getItem("synora_access_token");

    const response = await fetch(`${API_BASE_URL}/api/campus-issues`, {
      headers: {
        "Authorization": `Bearer ${token}`
      }
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Could not load complaints.");
    }

    const mappedComplaints = (result.issues || []).map(item => ({
      id: item.id,
      user: item.student_name || "Anonymous",
      username: item.username || "",
      title: item.title,
      category: item.category,
      description: item.description,
      status: item.status,
      date: item.created_at
        ? new Date(item.created_at).toLocaleDateString()
        : "Recently",
      is_anonymous: item.is_anonymous
    }));

    complaints.splice(0, complaints.length, ...mappedComplaints);

    renderComplaints();

  } catch (error) {
    console.error("Campus Issues loading error:", error);
    showMessage("complaintMessage", error.message);
  }
}


// ==========================================
// SUBMIT COMPLAINT
// ==========================================

$("complaintForm").addEventListener("submit", async event => {
  event.preventDefault();

  if (!currentUser) return;

  const title = $("complaintTitle").value.trim();
  const category = $("complaintCategory").value;
  const description = $("complaintDescription").value.trim();

  const isAnonymous =
    $("complaintAnonymous")?.checked || false;

  if (!title || !category || !description) {
    showMessage("complaintMessage", "Please fill in all fields.");
    return;
  }

  const button = $("complaintForm").querySelector('[type="submit"]');
  button.disabled = true;

  showMessage("complaintMessage", "Submitting complaint...");

  try {
    const token = localStorage.getItem("synora_access_token");

    const response = await fetch(`${API_BASE_URL}/api/campus-issues`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${token}`
      },
      body: JSON.stringify({
        title,
        category,
        description,
        is_anonymous: isAnonymous
      })
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Complaint submission failed.");
    }

    $("complaintForm").reset();

    await loadComplaints();

    showMessage(
      "complaintMessage",
      "Complaint submitted successfully!",
      true
    );

  } catch (error) {
    console.error("Complaint submission error:", error);
    showMessage("complaintMessage", error.message);
  } finally {
    button.disabled = false;
  }
});


// ==========================================
// RENDER COMPLAINTS
// ==========================================


function renderComplaints() {
  const isAdmin = currentUser?.role === "admin";

  const visibleComplaints = complaints;

  $("complaintList").innerHTML = visibleComplaints.map(item => `
    <article class="record">
      <h3>${escapeHTML(item.title)}</h3>
      <p>${escapeHTML(item.description)}</p>
      <p>Category: ${escapeHTML(item.category)}</p>
      <p>Submitted by: ${escapeHTML(item.user)}</p>
      <p>Date: ${escapeHTML(item.date)}</p>

      <span class="status ${statusClass(item.status)}">
        ${escapeHTML(item.status)}
      </span>
    </article>
  `).join("") || "<p>No complaints submitted yet.</p>";

  if (!isAdmin) return;

  $("adminComplaintList").innerHTML = complaints.map(item => `
    <article class="record">
      <h3>${escapeHTML(item.title)}</h3>
      <p>${escapeHTML(item.description)}</p>
      <p>Category: ${escapeHTML(item.category)}</p>
      <p>By: ${escapeHTML(item.user)}</p>

      <span class="status ${statusClass(item.status)}">
        ${escapeHTML(item.status)}
      </span>

      <div class="record-actions">
        <button
          data-status="Pending"
          data-id="${item.id}"
          ${item.status === "Pending" ? "disabled" : ""}
        >
          Pending
        </button>

        <button
          data-status="In Progress"
          data-id="${item.id}"
          ${item.status === "In Progress" ? "disabled" : ""}
        >
          In Progress
        </button>

        <button
          data-status="Resolved"
          data-id="${item.id}"
          ${item.status === "Resolved" ? "disabled" : ""}
        >
          Resolved
        </button>
      </div>
    </article>
  `).join("") || "<p>No complaints available.</p>";

  $("adminComplaintList")
    .querySelectorAll("[data-status]")
    .forEach(button => {

      button.addEventListener("click", async () => {
        if (currentUser?.role !== "admin") return;
        if (button.disabled) return;

        button.disabled = true;

        try {
          const token = localStorage.getItem("synora_access_token");

          const response = await fetch(
            `${API_BASE_URL}/api/campus-issues/${button.dataset.id}`,
            {
              method: "PATCH",
              headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${token}`
              },
              body: JSON.stringify({
                status: button.dataset.status
              })
            }
          );

          const result = await response.json();

          if (!response.ok) {
            throw new Error(result.error || "Status update failed.");
          }

          await loadComplaints();

        } catch (error) {
          console.error("Complaint status error:", error);
          alert(error.message);
          button.disabled = false;
        }
      });
    });
}


// ==========================================
// STUDENT SUGGESTIONS - SUPABASE API
// ==========================================

// LOAD SUGGESTIONS FROM DATABASE
async function loadSuggestions() {
  try {
    const token = localStorage.getItem("synora_access_token");

    const response = await fetch(`${API_BASE_URL}/api/suggestions`, {
      headers: {
        "Authorization": `Bearer ${token}`
      }
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Could not load suggestions.");
    }

    suggestions = (result.suggestions || result.items || []).map(item => ({
      id: item.id,
      title: item.title,
      description: item.description,
      isAnonymous: item.is_anonymous,
      user: item.student_name || "Anonymous",
      status: item.status,
      date: item.created_at
        ? new Date(item.created_at).toLocaleDateString()
        : "Recently"
    }));

    renderSuggestions();

  } catch (error) {
    console.error("Suggestions loading error:", error);
    showMessage("suggestionMessage", error.message);
  }
}


// SUBMIT SUGGESTION
$("suggestionForm").addEventListener("submit", async event => {
  event.preventDefault();

  if (!currentUser || currentUser.role !== "student") return;

  const title = $("suggestionTitle").value.trim();
  const description = $("suggestionDescription").value.trim();
  const anonymous = $("suggestionAnonymous")?.checked || false;

  if (!title || !description) {
    showMessage("suggestionMessage", "Please fill in all fields.");
    return;
  }

  const button = $("suggestionForm").querySelector('[type="submit"]');
  button.disabled = true;

  showMessage("suggestionMessage", "Submitting your suggestion...");

  try {
    const token = localStorage.getItem("synora_access_token");

    const response = await fetch(`${API_BASE_URL}/api/suggestions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${token}`
      },
      body: JSON.stringify({
        title,
        description,
        is_anonymous: anonymous
      })
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Suggestion submission failed.");
    }

    $("suggestionForm").reset();

    await loadSuggestions();

    showMessage(
      "suggestionMessage",
      "Your suggestion has been submitted successfully!",
      true
    );

  } catch (error) {
    console.error("Suggestion submission error:", error);
    showMessage("suggestionMessage", error.message);

  } finally {
    button.disabled = false;
  }
});


// RENDER SUGGESTIONS
function renderSuggestions() {
  const adminList = $("adminSuggestionList");
  const studentList = $("suggestionList");

  if (currentUser?.role === "admin") {
    const total = suggestions.length;

    const newCount = suggestions.filter(
      s => s.status === "Pending"
    ).length;

    const implementedCount = suggestions.filter(
      s => s.status === "Implemented"
    ).length;

    if ($("totalSuggestions")) {
      $("totalSuggestions").textContent = total;
    }

    if ($("newSuggestions")) {
      $("newSuggestions").textContent = newCount;
    }

    if ($("implementedSuggestions")) {
      $("implementedSuggestions").textContent = implementedCount;
    }

    if (adminList) {
      adminList.innerHTML = suggestions.map(item => `
        <article class="record">
          <h3>${escapeHTML(item.title)}</h3>

          <p>${escapeHTML(item.description)}</p>

          <p>
            Submitted by:
            ${item.isAnonymous
              ? "Anonymous"
              : escapeHTML(item.user || "Unknown")}
          </p>

          <p>Date: ${escapeHTML(item.date)}</p>

          <span class="status">
            ${escapeHTML(item.status)}
          </span>

          <div class="record-actions">
            <button type="button"
              data-suggestion-status="Under Review"
              data-suggestion-id="${item.id}">
              Under Review
            </button>

            <button type="button"
              data-suggestion-status="Implemented"
              data-suggestion-id="${item.id}">
              Implemented
            </button>

            <button type="button"
              class="btn-danger"
              data-delete-suggestion="${item.id}">
              Delete
            </button>
          </div>
        </article>
      `).join("") || "<p>No suggestions submitted yet.</p>";
    }
  }

  if (studentList && currentUser?.role === "student") {
    studentList.innerHTML = suggestions.map(item => `
      <article class="record">
        <h3>${escapeHTML(item.title)}</h3>

        <p>${escapeHTML(item.description)}</p>

        <span class="status">
          ${escapeHTML(item.status)}
        </span>
      </article>
    `).join("") || "<p>You have not submitted any suggestions yet.</p>";
  }

  // ADMIN STATUS UPDATE
  if (adminList && currentUser?.role === "admin") {

    adminList.querySelectorAll("[data-suggestion-status]").forEach(button => {
      button.addEventListener("click", async () => {
        if (currentUser?.role !== "admin") return;

        button.disabled = true;

        try {
          const token = localStorage.getItem("synora_access_token");

          const response = await fetch(
            `${API_BASE_URL}/api/suggestions/${button.dataset.suggestionId}`,
            {
              method: "PATCH",
              headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${token}`
              },
              body: JSON.stringify({
                status: button.dataset.suggestionStatus
              })
            }
          );

          const result = await response.json();

          if (!response.ok) {
            throw new Error(result.error || "Status update failed.");
          }

          await loadSuggestions();

        } catch (error) {
          alert(error.message);
          button.disabled = false;
        }
      });
    });


    // ADMIN DELETE SUGGESTION
    adminList.querySelectorAll("[data-delete-suggestion]").forEach(button => {
      button.addEventListener("click", async () => {
        if (currentUser?.role !== "admin") return;

        if (!confirm("Are you sure you want to delete this suggestion?")) {
          return;
        }

        button.disabled = true;

        try {
          const token = localStorage.getItem("synora_access_token");

          const response = await fetch(
            `${API_BASE_URL}/api/suggestions/${button.dataset.deleteSuggestion}`,
            {
              method: "DELETE",
              headers: {
                "Authorization": `Bearer ${token}`
              }
            }
          );

          const result = await response.json();

          if (!response.ok) {
            throw new Error(result.error || "Could not delete suggestion.");
          }

          await loadSuggestions();

        } catch (error) {
          alert(error.message);
          button.disabled = false;
        }
      });
    });
  }
}

// ==========================================
// LOST & FOUND - SUPABASE API
// ==========================================

async function loadLostReports() {
  const token = localStorage.getItem("synora_access_token");

  const response = await fetch(`${API_BASE_URL}/api/lost-found`, {
    headers: {
      "Authorization": `Bearer ${token}`
    }
  });

  const result = await response.json();

  if (!response.ok) {
    throw new Error(result.error || "Could not load reports.");
  }

  lostItems = (result.items || []).map(item => ({
    id: item.id,
    title: item.item_name,
    description: item.description,
    type: item.item_type,
    status: item.status,
    username: item.username,
    user: item.username,
    date: item.created_at
      ? new Date(item.created_at).toLocaleDateString()
      : "Not specified"
  }));

  renderLost();
}

// LOST AND FOUND


$("lostForm").addEventListener("submit", async event => {
  event.preventDefault();

  if (!currentUser) return;

  const title = $("lostTitle").value.trim();
  const description = $("lostDescription").value.trim();
  const type = $("lostStatus").value;

  if (!title || !description) {
    showMessage("lostMessage", "Please fill in all fields.");
    return;
  }

  const button = $("lostForm").querySelector('[type="submit"]');
  button.disabled = true;

  showMessage("lostMessage", "Submitting your report...");

  try {
    const token = localStorage.getItem("synora_access_token");

    const response = await fetch(`${API_BASE_URL}/api/lost-found`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${token}`
      },
      body: JSON.stringify({
        item_name: title,
        description: description,
        item_type: type
      })
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Report submission failed.");
    }

    $("lostForm").reset();

    await loadLostReports();

    showMessage(
      "lostMessage",
      "Your report has been submitted successfully!",
      true
    );

  } catch (error) {
    console.error("Lost & Found error:", error);

    showMessage("lostMessage", error.message);

  } finally {
    button.disabled = false;
  }
});

async function renderLost() {
  const isAdmin = currentUser?.role === "admin";

  const search = $("lostSearch")?.value.trim().toLowerCase() || "";
  const typeFilter = $("lostTypeFilter")?.value || "All";
  const statusFilter = $("lostStatusFilter")?.value || "All";

  const filteredItems = lostItems.filter(item => {
    const type = item.type || "Lost";
    const status = item.status === "Returned" ? "Returned" : "Open";

    const matchesSearch =
      (item.title || "").toLowerCase().includes(search) ||
      (item.description || "").toLowerCase().includes(search);

    const matchesType = typeFilter === "All" || type === typeFilter;
    const matchesStatus = statusFilter === "All" || status === statusFilter;

    return matchesSearch && matchesType && matchesStatus;
  });

  const reportsHTML = filteredItems.map(item => {
    const type = item.type || "Lost";
    const status = item.status === "Returned" ? "Returned" : "Open";

    return `
      <article class="record">
        <h3>${escapeHTML(item.title || "Untitled Report")}</h3>
        <p>${escapeHTML(item.description || "")}</p>
        <p>Report Type: <strong>${escapeHTML(type)}</strong></p>
        <p>Date: ${escapeHTML(item.date || "Not specified")}</p>

        ${isAdmin ? `
          <p>Reported by: ${escapeHTML(item.user || "Unknown")}</p>
        ` : ""}

        <span class="status ${statusClass(status)}">
          ${escapeHTML(status)}
        </span>

        <p>Contact school administration for assistance.</p>

        ${isAdmin ? `
          <div class="record-actions">
            ${status !== "Returned" ? `
              <button type="button"
                data-return-lost="${escapeHTML(String(item.id))}">
                Mark as Returned
              </button>
            ` : ""}

            <button type="button"
              class="btn-danger"
              data-delete-lost="${escapeHTML(String(item.id))}">
              Delete Report
            </button>
          </div>
        ` : ""}
      </article>
    `;
  }).join("") || "<p>No matching reports found.</p>";

  // Student Lost & Found page
  const studentList = $("lostList");
  if (studentList) {
    studentList.innerHTML = reportsHTML;
  }

  // Admin Panel Lost & Found section
  const adminList = $("adminLostList");
  if (adminList) {
    adminList.innerHTML = isAdmin
      ? reportsHTML
      : "";
  }

  // Attach admin action buttons
  if (!isAdmin) return;

  const containers = [studentList, adminList].filter(Boolean);

  containers.forEach(container => {
    container.querySelectorAll("[data-return-lost]").forEach(button => {
      button.addEventListener("click", async () => {
        const itemId = button.dataset.returnLost;
        const token = localStorage.getItem("synora_access_token");

        try {
          button.disabled = true;

          const response = await fetch(
            `${API_BASE_URL}/api/lost-found/${encodeURIComponent(itemId)}`,
            {
              method: "PATCH",
              headers: {
                "Authorization": `Bearer ${token}`,
                "Content-Type": "application/json"
              },
              body: JSON.stringify({ status: "Returned" })
            }
          );

          const result = await response.json();

          if (!response.ok) {
            throw new Error(result.error || "Could not update report.");
          }

          await loadLostReports();
          renderAll();
        } catch (error) {
          alert(error.message);
          button.disabled = false;
        }
      });
    });

    container.querySelectorAll("[data-delete-lost]").forEach(button => {
      button.addEventListener("click", async () => {
        if (!confirm("Are you sure you want to delete this report?")) return;

        const itemId = button.dataset.deleteLost;
        const token = localStorage.getItem("synora_access_token");

        try {
          button.disabled = true;

          const response = await fetch(
            `${API_BASE_URL}/api/lost-found/${encodeURIComponent(itemId)}`,
            {
              method: "DELETE",
              headers: {
                "Authorization": `Bearer ${token}`
              }
            }
          );

          const result = await response.json();

          if (!response.ok) {
            throw new Error(result.error || "Could not delete report.");
          }

          await loadLostReports();
          renderAll();
        } catch (error) {
          alert(error.message);
          button.disabled = false;
        }
      });
    });
  });
}

// LOST & FOUND SEARCH AND FILTERS

["lostSearch", "lostTypeFilter", "lostStatusFilter"].forEach(id => {
  const element = $(id);

  if (!element) return;

  element.addEventListener("input", renderLost);
  element.addEventListener("change", renderLost);
});

if ($("resetLostFilters")) {
  $("resetLostFilters").addEventListener("click", () => {
    $("lostSearch").value = "";
    $("lostTypeFilter").value = "All";
    $("lostStatusFilter").value = "All";
    renderLost();
  });
}
    


// ==========================================
// ANNOUNCEMENTS - SUPABASE INTEGRATION
// ==========================================

announcements = [];

// LOAD ANNOUNCEMENTS
async function loadAnnouncements() {
  const token = localStorage.getItem("synora_access_token");

  if (!token) {
    console.error("Announcement loading failed: Access token not found.");
    return;
  }

  try {
    const response = await fetch(`${API_BASE_URL}/api/announcements`, {
      method: "GET",
      headers: {
        "Authorization": `Bearer ${token}`
      }
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Could not load announcements.");
    }

    announcements = (result.announcements || []).map(item => ({
      id: item.id,
      title: item.title || "",
      text: item.content || "",
      club: item.category || "",
      date: item.created_at
        ? new Date(item.created_at).toLocaleDateString()
        : "",
      author: item.author || ""
    }));

    renderAnnouncements();

  } catch (error) {
    console.error("Load announcements error:", error);
    showMessage(
      "announcementMessage",
      error.message || "Could not load announcements.",
      false
    );
  }
}


// PUBLISH ANNOUNCEMENT
$("announcementForm").addEventListener("submit", async event => {
  event.preventDefault();

  if (currentUser?.role !== "admin") return;

  const title = $("announcementTitle").value.trim();
  const content = $("announcementText").value.trim();
  const category = $("announcementClub")?.value || "";

  if (!title || !content) {
    showMessage(
      "announcementMessage",
      "Please enter announcement title and content.",
      false
    );
    return;
  }

  const token = localStorage.getItem("synora_access_token");

  if (!token) {
    showMessage("announcementMessage", "Please login again.", false);
    return;
  }

  try {
    const response = await fetch(`${API_BASE_URL}/api/announcements`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${token}`
      },
      body: JSON.stringify({
        title,
        content,
        category
      })
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Could not publish announcement.");
    }

    $("announcementForm").reset();

    await loadAnnouncements();

    showMessage(
      "announcementMessage",
      "Announcement published successfully!",
      true
    );

  } catch (error) {
    console.error("Publish announcement error:", error);

    showMessage(
      "announcementMessage",
      error.message || "Could not publish announcement.",
      false
    );
  }
});


// RENDER ANNOUNCEMENTS
function renderAnnouncements() {
  $("announcementList").innerHTML =
    announcements.map(item => `
      <article class="record">
        <h3>${escapeHTML(item.title)}</h3>
        <p>${escapeHTML(item.text)}</p>
        <small>${escapeHTML(item.date)}</small>

        ${item.author
          ? `<small> | By: ${escapeHTML(item.author)}</small>`
          : ""
        }

        ${item.club
          ? `<p class="club-tag">Category: ${escapeHTML(item.club)}</p>`
          : ""
        }

        ${
          currentUser?.role === "admin"
            ? `<div class="record-actions">
                 <button class="btn-danger"
                   data-delete-announcement="${escapeHTML(item.id)}">
                   Delete
                 </button>
               </div>`
            : ""
        }
      </article>
    `).join("") || "<p>No announcements yet.</p>";


  // DELETE ANNOUNCEMENT
  $("announcementList")
    .querySelectorAll("[data-delete-announcement]")
    .forEach(button => {

      button.addEventListener("click", async () => {
        if (currentUser?.role !== "admin") return;

        if (!confirm("Delete this announcement?")) return;

        const token = localStorage.getItem("synora_access_token");
        const id = button.dataset.deleteAnnouncement;

        try {
          const response = await fetch(
            `${API_BASE_URL}/api/announcements/${encodeURIComponent(id)}`,
            {
              method: "DELETE",
              headers: {
                "Authorization": `Bearer ${token}`
              }
            }
          );

          const result = await response.json();

          if (!response.ok) {
            throw new Error(result.error || "Could not delete announcement.");
          }

          await loadAnnouncements();

        } catch (error) {
          console.error("Delete announcement error:", error);
          alert(error.message || "Could not delete announcement.");
        }
      });
    });


  // DASHBOARD ANNOUNCEMENTS
  $("dashboardAnnouncements").innerHTML =
    announcements.slice(0, 3).map(item => `
      <article class="record">
        <h3>${escapeHTML(item.title)}</h3>
        <p>${escapeHTML(item.text)}</p>
        <small>${escapeHTML(item.date)}</small>
      </article>
    `).join("") || "<p>No announcements yet.</p>";
}



// EVENTS

// Open event date calendar
$("openEventCalendar")?.addEventListener("click", () => {
  const dateInput = $("eventDate");
  if (!dateInput) return;

  if (typeof dateInput.showPicker === "function") {
    try {
      dateInput.showPicker();
      return;
    } catch (error) {}
  }

  dateInput.focus();
  dateInput.click();
});


// LOAD EVENTS FROM SUPABASE
async function loadEvents() {
  try {
    const result = await synoraAPI("/api/events");

    events = result.events || [];

    if (currentUser?.role === "admin") {
      const registrationResult = await synoraAPI(
        "/api/events/registrations"
      );
      eventRegistrations = registrationResult.registrations || [];
    } else if (currentUser?.role === "student") {
      const registrationResult = await synoraAPI(
        "/api/events/my-registrations"
      );
      eventRegistrations = registrationResult.registrations || [];
    } else {
      eventRegistrations = [];
    }

    renderEvents();
    renderMyEventRegistrations();
    renderAdminEventRegistrations();
    renderDashboardUpcomingEvents();

  } catch (error) {
    console.error("Events loading error:", error);
    showMessage("eventMessage", error.message || "Could not load events.");
  }
}


// ADD EVENT
$("eventForm")?.addEventListener("submit", async event => {
  event.preventDefault();

  if (currentUser?.role !== "admin") return;

  const title = $("eventTitle").value.trim();
  const date = $("eventDate").value;
  const description = $("eventDescription").value.trim();

  if (!title || !date || !description) {
    showMessage(
      "eventMessage",
      "Please enter the event name, date, and description."
    );
    return;
  }

  try {
    await synoraAPI("/api/events", "POST", {
      title,
      description,
      event_date: date
    });

    $("eventForm").reset();

    showMessage("eventMessage", "School event added successfully!", true);

    await loadEvents();

  } catch (error) {
    console.error("Add event error:", error);
    showMessage("eventMessage", error.message || "Could not add event.");
  }
});


// RENDER EVENTS
function renderEvents() {
  const container = $("eventList");
  if (!container) return;

  container.innerHTML = events.map(item => {
    const alreadyRegistered = eventRegistrations.some(registration =>
      String(registration.event_id) === String(item.id) &&
      registration.username === currentUser?.username
    );

    const eventDate = item.event_date || item.date || "";

    return `
      <article class="record">
        <h3>${escapeHTML(item.title || "")}</h3>
        <p>${escapeHTML(item.description || "")}</p>
        ${item.location ? `<p>Location: ${escapeHTML(item.location)}</p>` : ""}
        <span class="status">${escapeHTML(eventDate ? new Date(eventDate + "T00:00:00").toLocaleDateString("en-IN") : "Date not available")}</span>

        ${
          currentUser?.role === "student"
            ? `
              <div class="record-actions">
                <button
                  class="btn-primary"
                  data-register-event="${escapeHTML(String(item.id))}"
                  ${alreadyRegistered ? "disabled" : ""}
                >
                  ${alreadyRegistered ? "Already Registered ✓" : "Register Now"}
                </button>
              </div>
            `
            : ""
        }

        ${
          currentUser?.role === "admin"
            ? `
              <div class="record-actions">
                <button
                  class="btn-danger"
                  data-delete-event="${escapeHTML(String(item.id))}"
                >
                  Delete Event
                </button>
              </div>
            `
            : ""
        }
      </article>
    `;
  }).join("") || "<p>No upcoming events yet.</p>";

  container.querySelectorAll("[data-register-event]").forEach(button => {
    button.addEventListener("click", async () => {
      await registerForEvent(button.dataset.registerEvent);
    });
  });

  container.querySelectorAll("[data-delete-event]").forEach(button => {
    button.addEventListener("click", async () => {
      if (currentUser?.role !== "admin") return;
      if (!confirm("Are you sure you want to delete this event?")) return;

      try {
        await synoraAPI(
          `/api/events/${encodeURIComponent(button.dataset.deleteEvent)}`,
          "DELETE"
        );

        showMessage("eventMessage", "Event deleted successfully!", true);
        await loadEvents();

      } catch (error) {
        console.error("Delete event error:", error);
        showMessage("eventMessage", error.message || "Could not delete event.");
      }
    });
  });
}


// STUDENT EVENT REGISTRATION
async function registerForEvent(eventId) {
  if (!currentUser || currentUser.role !== "student") {
    alert("Only students can register for events.");
    return;
  }

  try {
    const result = await synoraAPI(
      `/api/events/${encodeURIComponent(eventId)}/register`,
      "POST",
      {}
    );

    alert(result.message || "Successfully registered!");
    await loadEvents();

  } catch (error) {
    console.error("Event registration error:", error);
    alert(error.message || "Could not register for this event.");
  }
}


// MY EVENT REGISTRATIONS
function renderMyEventRegistrations() {
  const container = $("myEventRegistrations");
  if (!container) return;

  if (!currentUser || currentUser.role !== "student") {
    container.innerHTML = "<p>Login as a student to view your registrations.</p>";
    return;
  }

  if (eventRegistrations.length === 0) {
    container.innerHTML = "<p>You have not registered for any events yet.</p>";
    return;
  }

  container.innerHTML = eventRegistrations.map(registration => {
    const selectedEvent = events.find(item =>
      String(item.id) === String(registration.event_id)
    );

    const eventTitle =
      selectedEvent?.title || registration.event_title || "School Event";

    const registeredAt = registration.created_at
      ? new Date(registration.created_at).toLocaleString()
      : "Not available";

    return `
      <div class="registration-item">
        <h3>${escapeHTML(eventTitle)}</h3>
        <p>Registered by: ${escapeHTML(registration.student_name || currentUser.name || "")}</p>
        <p>Registration date: ${escapeHTML(registeredAt)}</p>
        <span class="registration-status">Registered ✓</span>
      </div>
    `;
  }).join("");
}


// ADMIN REGISTRATION RECORDS
function renderAdminEventRegistrations() {
  const container = $("adminEventRegistrations");
  if (!container) return;

  if (!currentUser || currentUser.role !== "admin") {
    container.innerHTML = "<p>Administrator access required.</p>";
    return;
  }

  if (eventRegistrations.length === 0) {
    container.innerHTML = "<p>No event registrations yet.</p>";
    return;
  }

  container.innerHTML = eventRegistrations.map(registration => {
    const selectedEvent = events.find(item =>
      String(item.id) === String(registration.event_id)
    );

    const eventTitle =
      selectedEvent?.title || registration.event_title || "School Event";

    const registeredAt = registration.created_at
      ? new Date(registration.created_at).toLocaleString()
      : "Not available";

    return `
      <div class="registration-item">
        <h3>${escapeHTML(eventTitle)}</h3>
        <p>Student: ${escapeHTML(registration.student_name || "")}</p>
        <p>Username: ${escapeHTML(registration.username || "")}</p>
        <p>Class: ${escapeHTML(registration.class_name || "")} ${escapeHTML(registration.section || "")}</p>
        <p>Registered: ${escapeHTML(registeredAt)}</p>
        <span class="registration-status">
          ${escapeHTML(registration.registration_status || "Registered")}
        </span>
      </div>
    `;
  }).join("");
}


// DASHBOARD UPCOMING EVENTS
function renderDashboardUpcomingEvents() {
  const container = $("dashboardUpcomingEvents");
  if (!container) return;

  const today = new Date().toISOString().slice(0, 10);

  const upcoming = events
    .filter(item => (item.event_date || item.date || "") >= today)
    .sort((a, b) =>
      (a.event_date || a.date || "").localeCompare(
        b.event_date || b.date || ""
      )
    );

  container.innerHTML = upcoming.slice(0, 3).map(item => `
    <article class="record">
      <h3>${escapeHTML(item.title || "")}</h3>
      <p>${escapeHTML(item.description || "")}</p>
      <span class="status">
        ${escapeHTML((item.event_date || item.date) ? new Date((item.event_date || item.date) + "T00:00:00").toLocaleDateString("en-IN") : "Date not available")}
      </span>
    </article>
  `).join("") || "<p>No upcoming events available.</p>";
}
// LOAD REGISTERED ACCOUNTS FROM SUPABASE

async function loadRegisteredAccounts() {

  if (currentUser?.role !== "admin") return;

  const accountList = $("accountList");

  if (accountList) {
    accountList.innerHTML = "<p>Loading registered accounts...</p>";
  }

  try {

    const result = await synoraAPI("/api/admin/accounts");

    accounts = (result.accounts || []).map(account => ({
      ...account,
      id: account.id,
      studentClass: account.class_name || "",
      rollNumber: account.roll_number || "",
      studentId: account.admissionNumber || ""
    }));

    renderAccounts();
    renderDashboard();

    console.log("Registered accounts loaded:", accounts);

  } catch (error) {

    console.error("Accounts loading error:", error);

    if (accountList) {
      accountList.innerHTML =
        `<p>${escapeHTML(error.message)}</p>`;
    }

  }
}
// ADMIN ACCOUNTS


function renderAccounts() {
  if (!currentUser || currentUser.role !== "admin") {
    $("accountList").innerHTML =
      "<p>Administrator access is required to manage accounts.</p>";
    return;
  }

  $("accountList").innerHTML = accounts.map(account => {

    const isCurrentAccount =
      account.username === currentUser.username;

    const nextRole =
      account.role === "admin" ? "student" : "admin";

    const assignedHouse = findSynoraHouse(
      account.house || account.houseName
    );

    return `
      <article class="record account-record">

        <div class="account-details">

          <h3>${escapeHTML(account.name)}</h3>

          <p>Username: ${escapeHTML(account.username)}</p>

          <span class="status">${escapeHTML(account.role)}</span>

          ${
            account.role === "student" ? `

              <p><strong>Class:</strong>
                ${escapeHTML(account.studentClass || "Not provided")}
              </p>

              <p><strong>Section:</strong>
                ${escapeHTML(account.section || "Not provided")}
              </p>

              <p><strong>Roll Number:</strong>
                ${escapeHTML(account.rollNumber || "Not provided")}
              </p>

              <p><strong>Student ID:</strong>
                ${escapeHTML(account.studentId || "Not generated")}
              </p>

              <p><strong>House:</strong>
                ${assignedHouse ? assignedHouse.label : "Not assigned"}
              </p>

              <div class="account-house-control">

                <select
                  data-house-select="${account.id}"
                  aria-label="Assign student house"
                >
                  <option value="">Choose House</option>

                  ${SYNORA_HOUSES.map(house => `
                    <option
                      value="${house.value}"
                      ${assignedHouse?.value === house.value ? "selected" : ""}
                    >
                      ${house.label}
                    </option>
                  `).join("")}

                </select>

                <button
                  type="button"
                  data-save-house="${account.id}"
                >
                  Save House
                </button>

              </div>

            ` : ""
          }

          ${
            isCurrentAccount
              ? '<span class="account-self-note">Your current account</span>'
              : ""
          }

        </div>

        ${!isCurrentAccount ? `

          <div class="record-actions">

            <button type="button" data-toggle-role="${account.id}">
              Change to ${nextRole === "admin" ? "Admin" : "Student"}
            </button>

            <button
              type="button"
              class="btn-danger"
              data-delete-account="${account.id}"
            >
              Unregister Account
            </button>

          </div>

        ` : ""}

      </article>
    `;
  }).join("") || "<p>No accounts found.</p>";


  // CHANGE ACCOUNT ROLE

  $("accountList").querySelectorAll("[data-toggle-role]").forEach(button => {

    button.addEventListener("click", () => {

      if (currentUser?.role !== "admin") return;

    const target = accounts.find(a =>
  a.id === button.dataset.toggleRole
);
      if (!target || target.username === currentUser.username) return;

      const nextRole =
        target.role === "admin" ? "student" : "admin";

      if (!confirm(`Change ${target.username}'s role to ${nextRole}?`)) return;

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


  // DELETE ACCOUNT

  $("accountList").querySelectorAll("[data-delete-account]").forEach(button => {

    button.addEventListener("click", () => {

      if (currentUser?.role !== "admin") return;

     const target = accounts.find(a =>
  a.id === button.dataset.deleteAccount
);

      if (!target || target.username === currentUser.username) return;

      if (!confirm(`Unregister "${target.username}"? This removes the account from this browser's SYNORA data.`)) return;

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


  // ASSIGN HOUSE TO EXISTING STUDENTS

$("accountList").querySelectorAll("[data-save-house]").forEach(button => {

  button.addEventListener("click", async () => {

    if (currentUser?.role !== "admin") return;

    const target = accounts.find(a =>
      a.id === button.dataset.saveHouse
    );

    const select = button.closest(".record")
      ?.querySelector("[data-house-select]");

    if (!target || !select || !select.value) {
      alert("Please select a house first.");
      return;
    }

    const selectedHouse = select.value;

    button.disabled = true;
    button.textContent = "Saving...";

    try {

      await synoraAPI(
        `/api/admin/accounts/${target.id}/house`,
        "PUT",
        { house: selectedHouse }
      );

      target.house = selectedHouse;

      alert("Student house updated successfully!");

      renderAccounts();
      renderDashboard();

    } catch (error) {

      alert(error.message);

      button.disabled = false;
      button.textContent = "Save House";

    }

  });

});

} // End of renderAccounts()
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
      joinBtn.textContent = updated.includes(title)
        ? "Joined ✓ (Leave Club)"
        : "Join Club";

      renderClubCounts();
      renderClubMemberDetails(title);
    });

    actions.appendChild(joinBtn);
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

  const myComplaints = complaints.filter(
    item => item.username === currentUser?.username
  );

  const myClubs = getJoinedClubs();

  $("myComplaintCount").textContent = myComplaints.length;
  $("myClubCount").textContent = myClubs.length;

  $("dashboardMyComplaints").innerHTML =
    myComplaints.slice(-3).reverse().map(item => `
      <article class="record">
        <h3>${escapeHTML(item.title)}</h3>
        <p>${escapeHTML(item.description)}</p>
        <span class="status ${statusClass(item.status)}">
          ${escapeHTML(item.status)}
        </span>
      </article>
    `).join("") || "<p>You haven't submitted any complaints yet.</p>";

  const upcoming = events
    .filter(item => item.date && item.date >= new Date().toISOString().slice(0, 10))
    .sort((a, b) => a.date.localeCompare(b.date));

  $("dashboardUpcomingEvents").innerHTML =
    upcoming.slice(0, 3).map(item => `
      <article class="record">
        <h3>${escapeHTML(item.title)}</h3>
        <p>${escapeHTML(item.description)}</p>
        <span class="status">${escapeHTML(formatDate(item.date))}</span>
      </article>
    `).join("") || "<p>No upcoming events available.</p>";
      renderAnalytics();
}

// ==========================================
// SYNORA PROFESSIONAL ANALYTICS ENGINE 2.0
// ==========================================

function renderAnalytics() {
  renderComplaintAnalytics();
  renderActivityAnalytics();
  renderHouseAnalytics();
}


// ==========================================
// 1. PROFESSIONAL DOUGHNUT CHART
// ==========================================

function renderComplaintAnalytics() {

  const container = $("complaintAnalytics");
  if (!container) return;

  if (!complaints.length) {
    container.innerHTML = `
      <p class="analytics-empty">
        No complaint data available yet.
      </p>
    `;
    return;
  }

  const statuses = {};

  complaints.forEach(item => {

    const label = String(item.status || "Unknown").trim();
    const key = label.toLowerCase();

    if (!statuses[key]) {
      statuses[key] = {
        label,
        count: 0
      };
    }

    statuses[key].count++;

  });

  const entries = Object.values(statuses);

  const colors = {
    "pending": "#f59e0b",
    "in progress": "#3b82f6",
    "resolved": "#22c55e"
  };

  const circumference = 2 * Math.PI * 52;

  let offset = 0;

  const segments = entries.map(item => {

    const percentage = item.count / complaints.length;
    const dash = circumference * percentage;

    const color =
      colors[item.label.toLowerCase()] || "#8b5cf6";

    const circle = `
      <circle
        cx="80"
        cy="80"
        r="52"
        fill="none"
        stroke="${color}"
        stroke-width="16"
        stroke-dasharray="${dash} ${circumference - dash}"
        stroke-dashoffset="${-offset}"
      />
    `;

    offset += dash;

    return circle;

  }).join("");

  const legend = entries.map(item => {

    const color =
      colors[item.label.toLowerCase()] || "#8b5cf6";

    const percentage =
      Math.round((item.count / complaints.length) * 100);

    return `
      <div class="synora-legend-item">

        <span
          class="synora-legend-dot"
          style="--legend-color:${color}"
        ></span>

        <div>
          <strong>${escapeHTML(item.label)}</strong>
          <small>${item.count} complaints · ${percentage}%</small>
        </div>

      </div>
    `;

  }).join("");

  container.innerHTML = `

    <div class="synora-donut-layout">

      <div class="synora-donut-wrap">

        <svg
          class="synora-donut-svg"
          viewBox="0 0 160 160"
          role="img"
          aria-label="Complaint status doughnut chart"
        >

          <circle
            class="synora-donut-track"
            cx="80"
            cy="80"
            r="52"
          />

          <g transform="rotate(-90 80 80)">
            ${segments}
          </g>

          <text
            x="80"
            y="76"
            class="synora-donut-total"
          >${complaints.length}</text>

          <text
            x="80"
            y="98"
            class="synora-donut-caption"
          >Complaints</text>

        </svg>

      </div>

      <div class="synora-donut-legend">
        ${legend}
      </div>

    </div>

  `;

}


// ==========================================
// 2. PROFESSIONAL ACTIVITY BAR CHART
// ==========================================

function renderActivityAnalytics() {

  const container = $("activityAnalytics");
  if (!container) return;

  const activities = [

    {
      name: "Issues",
      count: complaints.length,
      color: "#3b82f6"
    },

    {
      name: "Suggestions",
      count: suggestions.length,
      color: "#8b5cf6"
    },

    {
      name: "Events",
      count: events.length,
      color: "#f97316"
    },

    {
      name: "Announcements",
      count: announcements.length,
      color: "#eab308"
    },

    {
      name: "Registrations",
      count: eventRegistrations.length,
      color: "#14b8a6"
    }

  ];

  const maximum = Math.max(
    ...activities.map(item => item.count),
    1
  );

  const total = activities.reduce(
    (sum, item) => sum + item.count,
    0
  );

  const bars = activities.map(item => {

    const percentage = item.count === 0
      ? 0
      : Math.max(5, (item.count / maximum) * 100);

    return `

      <div class="synora-bar-column">

        <strong class="synora-bar-value">
          ${item.count}
        </strong>

        <div class="synora-bar-track">

          <span
            class="synora-bar-fill"
            style="
              height:${percentage}%;
              --bar-color:${item.color};
            "
          ></span>

        </div>

        <span class="synora-bar-label">
          ${item.name}
        </span>

      </div>

    `;

  }).join("");

  container.innerHTML = `

    <div class="synora-chart-summary">
      <div>
        <small>Total recorded items</small>
        <strong>${total}</strong>
      </div>

      <span class="synora-live-label">
        ● Live data
      </span>
    </div>

    <div
      class="synora-activity-chart"
      role="img"
      aria-label="Bar chart comparing school activity records"
    >

      <div class="synora-bars">
        ${bars}
      </div>

    </div>

  `;

}


// ==========================================
// 3. HOUSE-WISE PARTICIPATION CHART
// ==========================================

function renderHouseAnalytics() {

  const container = $("houseAnalytics");
  if (!container) return;

  const counts = {};

  SYNORA_HOUSES.forEach(house => {
    counts[house.value] = 0;
  });

  const assignedStudents = accounts.filter(account =>
    account.role === "student" &&
    findSynoraHouse(account.house || account.houseName)
  ).length;

  const studentAccountsWithoutHouse = accounts.filter(account =>
    account.role === "student" &&
    !findSynoraHouse(account.house || account.houseName)
  ).length;


  // Anonymous suggestions are excluded because
  // their student identity is not stored.

  const activityRecords = [

    ...complaints,

    ...suggestions.filter(item =>
      !item.isAnonymous && item.username
    ),

    ...eventRegistrations

  ];


  activityRecords.forEach(record => {

    const account = accounts.find(user =>
      user.username === record.username
    );

    const house = findSynoraHouse(
      record.house ||
      record.houseName ||
      account?.house ||
      account?.houseName
    );

    if (house) {
      counts[house.value]++;
    }

  });


  // Show guidance if no student house has been assigned.

  if (assignedStudents === 0) {

    container.innerHTML = `

      <div class="house-data-notice">

        <span>🏠</span>

        <h3>House data is not available yet</h3>

        <p>
          Open Admin Panel → Registered Accounts
          and assign a house to each student.
          The comparison chart will update automatically.
        </p>

      </div>

    `;

    return;

  }


  const maximum = Math.max(
    ...Object.values(counts),
    1
  );

  const totalActivities = Object.values(counts).reduce(
    (sum, value) => sum + value,
    0
  );


  const houseRows = SYNORA_HOUSES.map(house => {

    const count = counts[house.value];

    const percentage = count === 0
      ? 0
      : Math.max(5, (count / maximum) * 100);

    return `

      <div class="synora-house-row">

        <div class="synora-house-info">

          <span
            class="synora-house-dot"
            style="--house-color:${house.color}"
          ></span>

          <strong>${house.label}</strong>

          <span class="synora-house-count">
            ${count}
          </span>

        </div>

        <div class="synora-house-track">

          <span
            class="synora-house-fill"
            style="
              width:${percentage}%;
              --house-color:${house.color};
            "
          ></span>

        </div>

      </div>

    `;

  }).join("");


  container.innerHTML = `

    <div class="synora-chart-summary">

      <div>
        <small>House-linked activity records</small>
        <strong>${totalActivities}</strong>
      </div>

      <span class="synora-live-label">
        ${assignedStudents} students assigned
      </span>

    </div>

    <div class="synora-house-chart">

      ${houseRows}

    </div>

    ${
      studentAccountsWithoutHouse > 0
        ? `
          <p class="house-data-note">
            ${studentAccountsWithoutHouse}
            student account(s) still need a house assignment.
          </p>
        `
        : ""
    }

  `;

}
// =====================================
// STUDENT DIGITAL ID CARD
// =====================================

function renderStudentDigitalID() {
  if (!currentUser || currentUser.role !== "student") return;

  const card = $("studentIdCard");
  if (!card) return;

  // Generate an admission number for older accounts if missing.
  $("idAdmissionNumber").textContent =
  currentUser.studentId || "Not assigned";

  const house = findSynoraHouse(
    currentUser.house || currentUser.houseName
  );

  $("idStudentName").textContent =
    currentUser.name || "Student Name";

  $("idAdmissionNumber").textContent =
    currentUser.studentId || "Not assigned";

  $("idClassSection").textContent =
    `${currentUser.studentClass || "—"} - ${currentUser.section || "—"}`;

  $("idRollNumber").textContent =
    currentUser.rollNumber || "—";

  $("idHouseName").textContent =
    house ? house.value : "Not assigned";

  const houseStrip = $("idHouseStrip");

  if (houseStrip) {
    houseStrip.style.backgroundColor =
      house ? house.color : "#334155";

    houseStrip.textContent = house
      ? `${house.value.toUpperCase()} HOUSE • SCHOOL PRIDE`
      : "SCHOOL PRIDE • STUDENT IDENTITY";
  }

  card.style.setProperty(
    "--id-house-color",
    house ? house.color : "#334155"
  );
}

// PRINT STUDENT DIGITAL ID

if ($("printStudentIdBtn")) {
  $("printStudentIdBtn").addEventListener("click", () => {
    if (!currentUser || currentUser.role !== "student") return;

    renderStudentDigitalID();
    window.print();
  });
}

 // ADMIN CLUB MANAGEMENT

function renderAdminClubManagement() {
  if (currentUser?.role !== "admin") return;

  const list = $("adminClubList");
  if (!list) return;

  $("adminTotalClubs").textContent = clubs.length;

  const totalMembers = clubs.reduce(
    (sum, club) => sum + Number(club.member_count || 0),
    0
  );

  $("adminTotalClubMembers").textContent = totalMembers;

  list.innerHTML = clubs.map(club => `
    <article class="record">
      <h3>${escapeHTML(getClubName(club))}</h3>

      <p>
        ${escapeHTML(club.description || "")}
      </p>

      <p><strong>Members:</strong>
        ${Number(club.member_count || 0)}
      </p>

      <button
        type="button"
        data-admin-view-members="${escapeHTML(getClubId(club))}"
      >
        View Members
      </button>
    </article>
  `).join("") || "<p>No clubs available.</p>";
}


async function viewAdminClubMembers(clubId) {
  if (currentUser?.role !== "admin") return;

  const club = clubs.find(
    item => String(getClubId(item)) === String(clubId)
  );

  if (!club) return;

  const section = $("adminClubMembersSection");
  const list = $("adminClubMembersList");

  $("adminSelectedClubName").textContent =
    `${getClubName(club)} – Members`;

  section.classList.remove("hidden");
  list.innerHTML = "<p>Loading members...</p>";

  try {
    const result = await synoraAPI(
      `/api/clubs/${encodeURIComponent(clubId)}/members`
    );

    const members = result.members || [];

    list.innerHTML = members.map(member => `
      <article class="record">
        <h3>${escapeHTML(member.student_name || member.username || "Student")}</h3>

        <p><strong>Username:</strong>
          ${escapeHTML(member.username || "—")}
        </p>

        <p><strong>Class:</strong>
          ${escapeHTML(member.class_name || "—")}
        </p>

        <p><strong>Section:</strong>
          ${escapeHTML(member.section || "—")}
        </p>

        <p><strong>House:</strong>
          ${escapeHTML(member.house || "Not assigned")}
        </p>
      </article>
    `).join("") || "<p>No students have joined this club yet.</p>";

  } catch (error) {
    console.error("Club members loading error:", error);
    list.innerHTML =
      "<p>Could not load club members. Please try again.</p>";
  }
}


$("adminClubList")?.addEventListener("click", event => {
  const button = event.target.closest("[data-admin-view-members]");
  if (!button) return;

  viewAdminClubMembers(button.dataset.adminViewMembers);
});


$("adminBackToClubs")?.addEventListener("click", () => {
  $("adminClubMembersSection").classList.add("hidden");
});


// ==========================================
// STUDENT ATTENDANCE - DASHBOARD
// ==========================================

async function loadStudentAttendance() {
  if (currentUser?.role !== "student") return;

  const message = $("studentAttendanceMessage");
  const chart = $("studentAttendanceChart");
  const history = $("studentAttendanceHistory");

  if (!chart || !history) return;

  try {
    if (message) message.textContent = "Loading attendance...";

    const [summaryResult, historyResult] = await Promise.all([
      synoraAPI("/api/attendance/summary"),
      synoraAPI("/api/attendance/my")
    ]);

    const summary = summaryResult.summary || {};
    const monthly = summaryResult.monthly || [];
    const records = historyResult.attendance || [];

    $("myAttendancePresent").textContent = summary.present ?? 0;
    $("myAttendanceAbsent").textContent = summary.absent ?? 0;
    $("myAttendanceTotal").textContent = summary.total ?? 0;

    const percentage = Number(summary.percentage || 0);

    $("myAttendancePercentage").textContent = `${percentage}%`;
    $("attendanceProgressLabel").textContent = `${percentage}%`;
    $("attendanceProgressFill").style.width =
      `${Math.min(100, Math.max(0, percentage))}%`;

    // MONTHLY CHART
    if (!monthly.length) {
      chart.innerHTML = "<p>No attendance records available yet.</p>";
    } else {
      chart.innerHTML = monthly.map(item => {
        const present = Number(item.present || 0);
        const absent = Number(item.absent || 0);
        const total = present + absent;
        const max = Math.max(total, 1);

        return `
          <div style="margin:18px 0;">
            <strong>${escapeHTML(item.month)}</strong>

            <div style="display:flex;gap:12px;margin-top:8px;">
              <div style="flex:1;">
                <small>Present: ${present}</small>
                <div style="height:12px;background:#e5e7eb;border-radius:20px;overflow:hidden;">
                  <div style="height:100%;width:${present / max * 100}%;background:#16a34a;border-radius:20px;"></div>
                </div>
              </div>

              <div style="flex:1;">
                <small>Absent: ${absent}</small>
                <div style="height:12px;background:#e5e7eb;border-radius:20px;overflow:hidden;">
                  <div style="height:100%;width:${absent / max * 100}%;background:#ef4444;border-radius:20px;"></div>
                </div>
              </div>
            </div>
          </div>
        `;
      }).join("");
    }

    // RECENT ATTENDANCE HISTORY
    if (!records.length) {
      history.innerHTML = "<p>No attendance history available yet.</p>";
    } else {
      history.innerHTML = [...records]
        .sort((a, b) =>
          String(b.attendance_date).localeCompare(String(a.attendance_date))
        )
        .slice(0, 10)
        .map(record => {
          const date = record.attendance_date
            ? new Date(record.attendance_date + "T00:00:00")
                .toLocaleDateString("en-IN")
            : "Date unavailable";

          const present = record.status === "present";

          return `
            <article class="record">
              <strong>${escapeHTML(date)}</strong>
              <span style="float:right;color:${present ? "#16a34a" : "#dc2626"};">
                ${present ? "Present ✓" : "Absent"}
              </span>
            </article>
          `;
        }).join("");
    }

    if (message) message.textContent = "";

  } catch (error) {
    console.error("Student attendance error:", error);

    if (message) {
      message.textContent =
        error.message || "Could not load attendance.";
    }
  }
}

// RENDER ALL

function renderAll() {
  renderDashboard();
  renderComplaints();
  renderSuggestions();
  renderLost();
  renderAnnouncements();
  renderEvents();
  renderDashboardUpcomingEvents();
  renderAccounts();
  renderTimetable();

  renderClubs();
  populateClubSelectors();
  renderAdminClubManagement();
  renderAchievements();
  populateAchievementStudents();
  // EVENT REGISTRATIONS
  renderMyEventRegistrations();
  renderAdminEventRegistrations();
  renderStudentDigitalID();
  if (currentUser?.role === "admin") {
  loadAdminAttendanceStudents();
}

if (currentUser?.role === "student") {
  loadStudentAttendance();
}
    if (currentUser?.role === "admin") {
    loadAdminAttendanceStudents();
  }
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
/* =========================================
   SYNORA LEARNING RESOURCES FUNCTIONALITY
========================================= */

const synoraLearningData = {
  "Study Materials": {
    icon: "📚",
    description: "Class 9 subject-wise notes and learning guides.",
    items: [
      {
        title: "Mathematics",
        icon: "📐",
        description: "Important concepts and formulas.",
        lessons: [
          {
            title: "Number Systems",
            notes: [
              "Natural numbers are counting numbers.",
              "Whole numbers include zero and natural numbers.",
              "Integers include positive numbers, negative numbers and zero.",
              "Rational numbers can be written in the form p/q, where q is not zero.",
              "Irrational numbers cannot be expressed as p/q."
            ],
            question: "Which of the following is an irrational number?",
            options: ["1/2", "√2", "0.5", "4"],
            answer: "√2"
          },
          {
            title: "Polynomials",
            notes: [
              "A polynomial is an algebraic expression made up of variables and coefficients.",
              "The highest power of the variable is called the degree of a polynomial.",
              "A polynomial with one term is called a monomial.",
              "A polynomial with two terms is called a binomial.",
              "A polynomial with three terms is called a trinomial."
            ],
            question: "What is the degree of 5x³ + 2x + 1?",
            options: ["1", "2", "3", "5"],
            answer: "3"
          }
        ]
      },
      {
        title: "Science",
        icon: "🔬",
        description: "Physics, Chemistry and Biology notes.",
        lessons: [
          {
            title: "Matter in Our Surroundings",
            notes: [
              "Matter is anything that has mass and occupies space.",
              "The three common states of matter are solid, liquid and gas.",
              "Particles of matter have spaces between them.",
              "Particles of matter are continuously moving.",
              "Temperature can affect the state of matter."
            ],
            question: "Which state of matter has a fixed shape and fixed volume?",
            options: ["Solid", "Liquid", "Gas", "None"],
            answer: "Solid"
          },
          {
            title: "The Fundamental Unit of Life",
            notes: [
              "The cell is the basic structural and functional unit of life.",
              "The cell membrane controls the movement of substances.",
              "The nucleus contains genetic material.",
              "Mitochondria are involved in cellular respiration.",
              "Plant cells generally have a cell wall and chloroplasts."
            ],
            question: "Which organelle is called the powerhouse of the cell?",
            options: ["Nucleus", "Mitochondria", "Ribosome", "Vacuole"],
            answer: "Mitochondria"
          }
        ]
      },
      {
        title: "Social Science",
        icon: "🌍",
        description: "History, Geography, Civics and Economics.",
        lessons: [
          {
            title: "The French Revolution",
            notes: [
              "The French Revolution began in 1789.",
              "French society was divided into three estates.",
              "The Third Estate included common people.",
              "The revolution challenged absolute monarchy and social inequality.",
              "Liberty, Equality and Fraternity became important revolutionary ideals."
            ],
            question: "In which year did the French Revolution begin?",
            options: ["1776", "1789", "1815", "1914"],
            answer: "1789"
          }
        ]
      },
      {
        title: "English",
        icon: "✍️",
        description: "Grammar, writing and literature.",
        lessons: [
          {
            title: "Parts of Speech",
            notes: [
              "A noun names a person, place, animal or thing.",
              "A pronoun is used in place of a noun.",
              "A verb expresses an action or state.",
              "An adjective describes a noun or pronoun.",
              "An adverb modifies a verb, adjective or another adverb."
            ],
            question: "Which part of speech describes a noun?",
            options: ["Verb", "Adjective", "Adverb", "Pronoun"],
            answer: "Adjective"
          }
        ]
      }
    ]
  },

  "Mathematics": {
    icon: "📐",
    description: "Practise mathematical concepts chapter by chapter.",
    items: [
      {
        title: "Number Systems",
        icon: "🔢",
        description: "Rational and irrational numbers.",
        lessons: [
          {
            title: "Number Systems Practice",
            notes: [
              "A rational number can be expressed as p/q, where p and q are integers and q ≠ 0.",
              "An irrational number has a non-terminating, non-repeating decimal expansion.",
              "Every integer is a rational number.",
              "The square root of a non-perfect square positive integer is irrational."
            ],
            question: "Which number is rational?",
            options: ["√3", "π", "3/4", "√5"],
            answer: "3/4"
          }
        ]
      },
      {
        title: "Polynomials",
        icon: "🧮",
        description: "Terms, coefficients and degrees.",
        lessons: [
          {
            title: "Polynomial Practice",
            notes: [
              "The degree of a non-zero polynomial is the highest power of its variable.",
              "The constant polynomial has degree zero if it is non-zero.",
              "The zero polynomial has no defined degree."
            ],
            question: "What is the degree of 7x² + 3x + 9?",
            options: ["1", "2", "3", "9"],
            answer: "2"
          }
        ]
      },
      {
        title: "Linear Equations",
        icon: "📊",
        description: "Understand equations in two variables.",
        lessons: [
          {
            title: "Linear Equation Practice",
            notes: [
              "A linear equation in two variables can be written as ax + by + c = 0.",
              "A solution is an ordered pair that satisfies the equation.",
              "A linear equation in two variables generally has infinitely many solutions."
            ],
            question: "Which ordered pair satisfies x + y = 5?",
            options: ["(1, 2)", "(2, 3)", "(4, 4)", "(0, 6)"],
            answer: "(2, 3)"
          }
        ]
      },
      {
        title: "Geometry",
        icon: "📏",
        description: "Lines, angles and triangles.",
        lessons: [
          {
            title: "Geometry Practice",
            notes: [
              "The sum of the angles of a triangle is 180°.",
              "Vertically opposite angles are equal.",
              "A straight angle measures 180°.",
              "The sum of angles around a point is 360°."
            ],
            question: "What is the sum of the interior angles of a triangle?",
            options: ["90°", "180°", "270°", "360°"],
            answer: "180°"
          }
        ]
      }
    ]
  },

  "Science": {
    icon: "🔬",
    description: "Explore scientific theory and practical learning.",
    items: [
      {
        title: "Physics",
        icon: "⚡",
        description: "Motion, force and gravitation.",
        lessons: [
          {
            title: "Motion",
            notes: [
              "Distance is the total path travelled by an object.",
              "Displacement is the shortest directed distance between initial and final positions.",
              "Speed = Distance / Time.",
              "Velocity is displacement per unit time.",
              "Acceleration is the rate of change of velocity."
            ],
            question: "What is the SI unit of speed?",
            options: ["Metre", "Second", "Metre per second", "Newton"],
            answer: "Metre per second"
          }
        ]
      },
      {
        title: "Chemistry",
        icon: "🧪",
        description: "Atoms, molecules and matter.",
        lessons: [
          {
            title: "Atoms and Molecules",
            notes: [
              "An atom is the smallest unit of an element that retains its chemical properties.",
              "A molecule consists of two or more atoms chemically bonded together.",
              "The chemical formula of water is H₂O.",
              "The molecular mass is the sum of the atomic masses of all atoms in a molecule."
            ],
            question: "What is the chemical formula of water?",
            options: ["CO₂", "H₂O", "O₂", "NaCl"],
            answer: "H₂O"
          }
        ]
      },
      {
        title: "Biology",
        icon: "🌱",
        description: "Cells, tissues and living organisms.",
        lessons: [
          {
            title: "Cell Biology",
            notes: [
              "Cells are the basic units of life.",
              "The nucleus controls many activities of the cell.",
              "The cell membrane is selectively permeable.",
              "Plant cells have a cell wall outside the cell membrane."
            ],
            question: "Which structure controls the activities of a cell?",
            options: ["Nucleus", "Cell wall", "Vacuole", "Cytoplasm"],
            answer: "Nucleus"
          }
        ]
      },
      {
        title: "Practical Learning",
        icon: "🧫",
        description: "Observation-based science activities.",
        lessons: [
          {
            title: "Microscope Observation",
            notes: [
              "A microscope helps us observe objects too small to see clearly with the naked eye.",
              "Prepare a slide according to your teacher's instructions.",
              "Begin observation using the lowest magnification.",
              "Record your observations in a labelled diagram.",
              "Always handle laboratory equipment under teacher supervision."
            ],
            question: "What is the main use of a microscope?",
            options: [
              "To measure temperature",
              "To observe tiny objects",
              "To measure mass",
              "To measure time"
            ],
            answer: "To observe tiny objects"
          }
        ]
      }
    ]
  },

  "General Knowledge": {
    icon: "🌍",
    description: "Discover facts about India, the world, science and history.",
    items: [
      {
        title: "India",
        icon: "🇮🇳",
        description: "Indian geography, culture and history.",
        lessons: [
          {
            title: "India Quiz",
            notes: [
              "New Delhi is the capital of India.",
              "The Indian Constitution came into effect on 26 January 1950.",
              "The national animal of India is the Bengal tiger.",
              "The national aquatic animal of India is the Ganges river dolphin."
            ],
            question: "When did the Constitution of India come into effect?",
            options: ["15 August 1947", "26 January 1950", "2 October 1950", "26 November 1949"],
            answer: "26 January 1950"
          }
        ]
      },
      {
        title: "World Geography",
        icon: "🗺️",
        description: "Continents, oceans and countries.",
        lessons: [
          {
            title: "World Geography Quiz",
            notes: [
              "There are seven continents.",
              "The Pacific Ocean is the largest ocean.",
              "Mount Everest is the highest mountain above sea level.",
              "The Equator divides Earth into the Northern and Southern Hemispheres."
            ],
            question: "Which is the largest ocean?",
            options: ["Atlantic", "Indian", "Pacific", "Arctic"],
            answer: "Pacific"
          }
        ]
      },
      {
        title: "Science and Technology",
        icon: "🚀",
        description: "Discoveries, inventions and space.",
        lessons: [
          {
            title: "Science Quiz",
            notes: [
              "The Sun is a star.",
              "Earth revolves around the Sun.",
              "The speed of light in vacuum is approximately 300,000 kilometres per second.",
              "ISRO is India's national space agency."
            ],
            question: "What is the name of India's space agency?",
            options: ["NASA", "ESA", "ISRO", "JAXA"],
            answer: "ISRO"
          }
        ]
      },
      {
        title: "History and Heritage",
        icon: "🏛️",
        description: "Civilisations, monuments and heritage.",
        lessons: [
          {
            title: "History Quiz",
            notes: [
              "The Taj Mahal is located in Agra.",
              "The Great Wall is located in China.",
              "The Indus Valley Civilisation was one of the world's early urban civilisations.",
              "India celebrates Independence Day on 15 August."
            ],
            question: "Where is the Taj Mahal located?",
            options: ["Delhi", "Agra", "Jaipur", "Lucknow"],
            answer: "Agra"
          }
        ]
      }
    ]
  }
};

function synoraEscape(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

/* =========================================
   SYNORA LEARNING HUB + 80 QUESTION QUIZZES
========================================= */

const SYNORA_QUIZZES = {
  "Study Materials": [
    ["Which word is a noun?", ["Quickly", "Honesty", "Beautiful", "Run"], 1, "Honesty is an abstract noun."],
    ["Which is a pronoun?", ["School", "They", "Happy", "Write"], 1, "They is a personal pronoun."],
    ["Which is the past tense of 'go'?", ["Goed", "Gone", "Went", "Going"], 2, "Went is the simple past tense of go."],
    ["Which punctuation mark ends a question?", [".", ",", "?", "!"], 2, "A question mark ends an interrogative sentence."],
    ["Who wrote Romeo and Juliet?", ["Charles Dickens", "William Shakespeare", "R.K. Narayan", "Ruskin Bond"], 1, "William Shakespeare wrote Romeo and Juliet."],
    ["Which is a synonym of 'brave'?", ["Cowardly", "Courageous", "Weak", "Lazy"], 1, "Courageous means brave."],
    ["Which is an antonym of 'ancient'?", ["Old", "Historic", "Modern", "Past"], 2, "Modern is the opposite of ancient."],
    ["What is the plural of 'child'?", ["Childs", "Children", "Childes", "Childrens"], 1, "Children is the correct plural form."],
    ["Which part of speech describes a verb?", ["Noun", "Adverb", "Pronoun", "Article"], 1, "An adverb can modify a verb."],
    ["Which is a complete sentence?", ["Because it rained", "The little boy", "Birds fly in the sky.", "After the class"], 2, "It expresses a complete thought."],
    ["Who was the first Mughal emperor of India?", ["Akbar", "Babur", "Humayun", "Shah Jahan"], 1, "Babur founded the Mughal Empire in India."],
    ["The French Revolution began in which year?", ["1776", "1789", "1815", "1857"], 1, "The French Revolution began in 1789."],
    ["Which is the largest continent?", ["Africa", "Europe", "Asia", "Australia"], 2, "Asia is the largest continent."],
    ["What is the capital of Bihar?", ["Gaya", "Patna", "Bhagalpur", "Darbhanga"], 1, "Patna is the capital of Bihar."],
    ["Which line divides Earth into two hemispheres?", ["Tropic of Cancer", "Prime Meridian", "Equator", "Arctic Circle"], 2, "The Equator divides Earth into Northern and Southern Hemispheres."],
    ["What is the main purpose of a summary?", ["Add new facts", "Present main ideas briefly", "Make a story longer", "Copy every sentence"], 1, "A summary presents only the important ideas."],
    ["Which is a reliable study habit?", ["Only memorising", "Regular revision", "Skipping difficult topics", "Studying without breaks"], 1, "Regular revision helps strengthen learning."],
    ["What should you do before writing an essay?", ["Ignore the topic", "Plan your main points", "Write random sentences", "Skip the introduction"], 1, "Planning helps organise ideas."],
    ["Which source is usually best for checking a textbook topic?", ["Random comment", "Official textbook", "Unverified message", "Advertisement"], 1, "The prescribed textbook is a reliable starting source."],
    ["What does a bibliography list?", ["Exam marks", "Sources used", "Class timetable", "Chapter questions"], 1, "A bibliography lists the sources consulted."]
  ],

  "Mathematics": [
    ["Which is an irrational number?", ["1/2", "0.25", "√2", "4"], 2, "√2 cannot be expressed as a ratio of two integers."],
    ["What is the degree of 5x³ + 2x + 1?", ["1", "2", "3", "5"], 2, "The highest power of x is 3."],
    ["What is the value of 2³?", ["6", "8", "9", "12"], 1, "2 × 2 × 2 = 8."],
    ["Which point lies on the x-axis?", ["(0, 4)", "(3, 0)", "(2, 5)", "(1, 1)"], 1, "Every point on the x-axis has y-coordinate zero."],
    ["What is the solution of x + 4 = 9?", ["3", "4", "5", "6"], 2, "Subtract 4 from both sides: x = 5."],
    ["What is the sum of angles in a triangle?", ["90°", "180°", "270°", "360°"], 1, "The interior angles of a triangle add up to 180°."],
    ["A right angle measures:", ["45°", "90°", "180°", "360°"], 1, "A right angle is exactly 90°."],
    ["What is the value of (−3)²?", ["−9", "−6", "6", "9"], 3, "−3 multiplied by −3 equals 9."],
    ["What is the coefficient of x in 7x + 4?", ["4", "7", "x", "11"], 1, "The number multiplying x is 7."],
    ["How many solutions can a linear equation in two variables generally have?", ["One", "Two", "Infinitely many", "None always"], 2, "A linear equation in two variables generally has infinitely many ordered-pair solutions."],
    ["What is the perimeter of a square of side 5 cm?", ["10 cm", "15 cm", "20 cm", "25 cm"], 2, "Perimeter = 4 × side = 20 cm."],
    ["What is the area of a rectangle of length 8 cm and breadth 3 cm?", ["11 cm²", "22 cm²", "24 cm²", "30 cm²"], 2, "Area = length × breadth = 24 cm²."],
    ["Which is a factor of x² − 9?", ["x − 2", "x − 3", "x + 2", "x + 1"], 1, "x² − 9 = (x − 3)(x + 3)."],
    ["What is the complement of 35°?", ["45°", "55°", "65°", "145°"], 1, "Complementary angles add up to 90°; 90° − 35° = 55°."],
    ["What is the mean of 2, 4 and 6?", ["3", "4", "5", "6"], 1, "Mean = (2 + 4 + 6) ÷ 3 = 4."],
    ["What is the probability of getting a head on a fair coin?", ["0", "1/4", "1/2", "1"], 2, "There are two equally likely outcomes, so the probability is 1/2."],
    ["How many sides does a hexagon have?", ["5", "6", "7", "8"], 1, "A hexagon has six sides."],
    ["What is the value of 3² + 4²?", ["7", "12", "25", "49"], 2, "9 + 16 = 25."],
    ["What is the median of 3, 5, 7, 9, 11?", ["5", "7", "9", "11"], 1, "The middle value in the ordered list is 7."],
    ["What is the square root of 144?", ["10", "11", "12", "14"], 2, "12 × 12 = 144."]
  ],

  "Science": [
    ["What is the SI unit of speed?", ["Metre", "Second", "Metre per second", "Newton"], 2, "Speed is measured in metres per second."],
    ["Which organelle is called the powerhouse of the cell?", ["Nucleus", "Mitochondria", "Ribosome", "Vacuole"], 1, "Mitochondria release energy through cellular respiration."],
    ["What is the chemical formula of water?", ["CO₂", "H₂O", "O₂", "NaCl"], 1, "A water molecule contains two hydrogen atoms and one oxygen atom."],
    ["Which state of matter has a fixed shape and volume?", ["Solid", "Liquid", "Gas", "All"], 0, "Solids have a fixed shape and a fixed volume."],
    ["What is the SI unit of force?", ["Joule", "Watt", "Newton", "Pascal"], 2, "Force is measured in newtons."],
    ["Which gas do plants absorb during photosynthesis?", ["Oxygen", "Nitrogen", "Carbon dioxide", "Hydrogen"], 2, "Plants use carbon dioxide to make food during photosynthesis."],
    ["What is the approximate value of acceleration due to gravity on Earth?", ["1.8 m/s²", "9.8 m/s²", "18 m/s²", "98 m/s²"], 1, "Near Earth's surface, g is approximately 9.8 m/s²."],
    ["Which part of a plant absorbs water from the soil?", ["Flower", "Root", "Fruit", "Leaf"], 1, "Roots absorb water and minerals from the soil."],
    ["What is the basic structural unit of life?", ["Atom", "Tissue", "Cell", "Organ"], 2, "The cell is the basic structural and functional unit of life."],
    ["Which instrument is used to observe tiny objects?", ["Telescope", "Microscope", "Barometer", "Thermometer"], 1, "A microscope magnifies tiny objects."],
    ["What is the pH of a neutral solution at room temperature?", ["0", "5", "7", "14"], 2, "A neutral solution has a pH of 7 at room temperature."],
    ["Which particle has a negative charge?", ["Proton", "Neutron", "Electron", "Nucleus"], 2, "Electrons carry a negative electric charge."],
    ["What is the process of changing liquid into gas called?", ["Freezing", "Condensation", "Evaporation", "Melting"], 2, "Evaporation changes a liquid into vapour."],
    ["Which tissue transports water in plants?", ["Phloem", "Xylem", "Epidermis", "Muscle"], 1, "Xylem transports water and minerals from roots."],
    ["Which law states that every action has an equal and opposite reaction?", ["First law", "Second law", "Third law", "Law of gravitation"], 2, "Newton's third law describes action and reaction pairs."],
    ["What is the SI unit of work?", ["Newton", "Joule", "Watt", "Metre"], 1, "Work is measured in joules."],
    ["Which type of energy is possessed by a moving object?", ["Potential", "Kinetic", "Chemical", "Nuclear"], 1, "Moving objects possess kinetic energy."],
    ["Sound travels fastest through:", ["Vacuum", "Gases", "Liquids", "Solids"], 3, "Sound generally travels faster through solids than liquids and gases."],
    ["Which blood cells help fight infections?", ["Red blood cells", "White blood cells", "Platelets", "None"], 1, "White blood cells help protect the body from infections."],
    ["What is the main source of energy for Earth's climate system?", ["Moon", "Sun", "Earth's core", "Stars"], 1, "Solar energy drives most weather and climate processes."]
  ],

  "General Knowledge": [
    ["What is the capital of India?", ["Mumbai", "New Delhi", "Kolkata", "Chennai"], 1, "New Delhi is the capital of India."],
    ["When did the Constitution of India come into effect?", ["15 August 1947", "26 January 1950", "2 October 1950", "26 November 1949"], 1, "It came into effect on 26 January 1950."],
    ["Which is the largest ocean?", ["Atlantic", "Indian", "Pacific", "Arctic"], 2, "The Pacific Ocean is the largest ocean on Earth."],
    ["Which is the highest mountain above sea level?", ["K2", "Kangchenjunga", "Mount Everest", "Makalu"], 2, "Mount Everest is the highest mountain above sea level."],
    ["How many continents are there?", ["5", "6", "7", "8"], 2, "There are seven continents."],
    ["Which planet is known as the Red Planet?", ["Venus", "Mars", "Jupiter", "Mercury"], 1, "Iron-rich dust gives Mars its reddish appearance."],
    ["What is the national animal of India?", ["Lion", "Elephant", "Bengal tiger", "Leopard"], 2, "The Bengal tiger is India's national animal."],
    ["Where is the Taj Mahal located?", ["Delhi", "Agra", "Jaipur", "Lucknow"], 1, "The Taj Mahal is located in Agra, Uttar Pradesh."],
    ["Which organisation is India's space agency?", ["NASA", "ESA", "ISRO", "JAXA"], 2, "ISRO is the Indian Space Research Organisation."],
    ["Which is the largest hot desert in the world?", ["Gobi", "Sahara", "Thar", "Kalahari"], 1, "The Sahara is the world's largest hot desert."],
    ["Who wrote India's national anthem?", ["Bankim Chandra Chatterjee", "Rabindranath Tagore", "Sarojini Naidu", "Subhas Chandra Bose"], 1, "Rabindranath Tagore wrote Jana Gana Mana."],
    ["Which river is often called the lifeline of Egypt?", ["Amazon", "Nile", "Danube", "Thames"], 1, "The Nile has supported agriculture and settlements in Egypt for centuries."],
    ["Which country is famous for the Great Wall?", ["India", "Japan", "China", "Thailand"], 2, "The Great Wall is in China."],
    ["What is the currency of Japan?", ["Won", "Yuan", "Yen", "Ringgit"], 2, "Japan uses the yen."],
    ["Which is the smallest continent by land area?", ["Europe", "Australia", "South America", "Antarctica"], 1, "Australia is the smallest continent by land area."],
    ["Which gas is most abundant in Earth's atmosphere?", ["Oxygen", "Carbon dioxide", "Nitrogen", "Hydrogen"], 2, "Nitrogen makes up about 78% of dry air."],
    ["In which year did the French Revolution begin?", ["1776", "1789", "1815", "1914"], 1, "The French Revolution began in 1789."],
    ["Which Indian state is famous for the classical dance Kathakali?", ["Bihar", "Kerala", "Punjab", "Assam"], 1, "Kathakali is a classical dance-drama tradition of Kerala."],
    ["What is the national aquatic animal of India?", ["Blue whale", "Ganges river dolphin", "Shark", "Sea turtle"], 1, "The Ganges river dolphin is India's national aquatic animal."],
    ["Which is the nearest star to Earth?", ["Sirius", "Polaris", "The Sun", "Proxima Centauri"], 2, "The Sun is the nearest star to Earth."]
  ]
};

// Quiz state
let synoraResourceOverlay = null;
let synoraCurrentCategory = "";
let synoraCurrentItem = null;
let synoraCurrentLesson = null;
let synoraResourceLevel = "categories";

let synoraQuizQuestions = [];
let synoraQuizIndex = 0;
let synoraQuizScore = 0;
let synoraQuizAnswered = false;

function synoraCreateResourceOverlay() {
  if (synoraResourceOverlay) return;

  synoraResourceOverlay = document.createElement("div");
  synoraResourceOverlay.className = "resource-overlay hidden";
  synoraResourceOverlay.id = "synoraResourceOverlay";

  synoraResourceOverlay.innerHTML = `
    <div class="resource-container">
      <div class="resource-top">
        <button class="resource-back" id="resourceBack">← Back</button>
        <button class="resource-close" id="resourceClose" aria-label="Close">×</button>
      </div>
      <div id="resourceView"></div>
    </div>
  `;

  document.body.appendChild(synoraResourceOverlay);

  document.getElementById("resourceClose")
    .addEventListener("click", synoraCloseResources);

  document.getElementById("resourceBack")
    .addEventListener("click", synoraResourceBack);

  synoraResourceOverlay.addEventListener("click", synoraResourceClick);
}

function synoraOpenResources(category) {
  if (!synoraLearningData[category]) return;

  synoraCreateResourceOverlay();

  synoraCurrentCategory = category;
  synoraCurrentItem = null;
  synoraCurrentLesson = null;
  synoraResourceLevel = "items";

  synoraResourceOverlay.classList.remove("hidden");
  synoraRenderResourceItems();
}

function synoraCloseResources() {
  if (synoraResourceOverlay) {
    synoraResourceOverlay.classList.add("hidden");
  }
}

function synoraResourceBack() {
  if (synoraResourceLevel === "quiz") {
    synoraResourceLevel = "items";
    synoraRenderResourceItems();
  } else if (synoraResourceLevel === "result") {
    synoraResourceLevel = "items";
    synoraRenderResourceItems();
  } else if (synoraResourceLevel === "lesson") {
    synoraResourceLevel = "lessons";
    synoraRenderLessons();
  } else if (synoraResourceLevel === "lessons") {
    synoraResourceLevel = "items";
    synoraRenderResourceItems();
  } else {
    synoraCloseResources();
  }
}

function synoraRenderResourceItems() {
  const category = synoraLearningData[synoraCurrentCategory];
  const view = document.getElementById("resourceView");

  document.getElementById("resourceBack").textContent = "← Back";

  view.innerHTML = `
    <div class="resource-heading">
      <p class="eyebrow">SYNORA LEARNING HUB</p>
      <h1>${category.icon} ${synoraEscape(synoraCurrentCategory)}</h1>
      <p>${synoraEscape(category.description)}</p>
      <button type="button" class="primary-btn" data-start-quiz>
        🧠 Start 20-Question Quiz
      </button>
    </div>

    <div class="resource-grid">
      ${category.items.map((item, index) => `
        <div class="resource-item" data-resource-item="${index}">
          <div class="resource-symbol">${item.icon}</div>
          <h3>${synoraEscape(item.title)}</h3>
          <p>${synoraEscape(item.description)}</p>
          <span class="module-tag">Open learning material →</span>
        </div>
      `).join("")}
    </div>
  `;
}

function synoraRenderLessons() {
  const view = document.getElementById("resourceView");

  document.getElementById("resourceBack").textContent = "← Back to topics";

  view.innerHTML = `
    <div class="resource-heading">
      <p class="eyebrow">${synoraEscape(synoraCurrentCategory)}</p>
      <h1>${synoraEscape(synoraCurrentItem.title)}</h1>
      <p>${synoraEscape(synoraCurrentItem.description)}</p>
    </div>

    <div class="resource-grid">
      ${synoraCurrentItem.lessons.map((lesson, index) => `
        <div class="resource-item" data-resource-lesson="${index}">
          <div class="resource-symbol">📖</div>
          <h3>${synoraEscape(lesson.title)}</h3>
          <p>${lesson.notes.length} learning points · Includes a practice question</p>
          <span class="module-tag">Read and practise →</span>
        </div>
      `).join("")}
    </div>
  `;
}

function synoraRenderLesson() {
  const lesson = synoraCurrentLesson;
  const view = document.getElementById("resourceView");

  document.getElementById("resourceBack").textContent = "← Back to chapters";

  view.innerHTML = `
    <div class="resource-heading">
      <p class="eyebrow">${synoraEscape(synoraCurrentCategory)}</p>
      <h1>📖 ${synoraEscape(lesson.title)}</h1>
      <p>Read the notes carefully and try the practice question below.</p>
    </div>

    <div class="resource-content">
      <h2>Learning Notes</h2>
      <ul>
        ${lesson.notes.map(note => `<li>${synoraEscape(note)}</li>`).join("")}
      </ul>

      <div class="resource-question">
        <h3>🧠 Check Your Understanding</h3>
        <p>${synoraEscape(lesson.question)}</p>

        ${lesson.options.map(option => `
          <button type="button" data-old-resource-answer="${synoraEscape(option)}">
            ${synoraEscape(option)}
          </button>
        `).join("")}

        <p class="resource-feedback" id="resourceFeedback" aria-live="polite"></p>
      </div>
    </div>
  `;
}

function synoraStartQuiz() {
  synoraQuizQuestions = [...SYNORA_QUIZZES[synoraCurrentCategory]];
  synoraQuizIndex = 0;
  synoraQuizScore = 0;
  synoraQuizAnswered = false;

  synoraResourceLevel = "quiz";
  synoraRenderQuizQuestion();
}

function synoraRenderQuizQuestion() {
  const view = document.getElementById("resourceView");
  const q = synoraQuizQuestions[synoraQuizIndex];

  document.getElementById("resourceBack").textContent = "← Exit Quiz";

  view.innerHTML = `
    <div class="resource-heading">
      <p class="eyebrow">SYNORA QUIZ CHALLENGE</p>
      <h1>${synoraEscape(synoraCurrentCategory)} Quiz</h1>
      <p>Question ${synoraQuizIndex + 1} of ${synoraQuizQuestions.length}</p>
      <p><strong>Current score: ${synoraQuizScore}</strong></p>
    </div>

    <div class="resource-content">
      <div class="quiz-progress">
        <div style="width:${((synoraQuizIndex + 1) / synoraQuizQuestions.length) * 100}%"></div>
      </div>

      <h2>${synoraQuizIndex + 1}. ${synoraEscape(q[0])}</h2>

      <div class="quiz-options">
        ${q[1].map((option, index) => `
          <button type="button" class="quiz-option" data-quiz-option="${index}">
            ${String.fromCharCode(65 + index)}. ${synoraEscape(option)}
          </button>
        `).join("")}
      </div>

      <div id="quizFeedback" class="resource-feedback" aria-live="polite"></div>

      <button type="button" class="primary-btn hidden" id="quizNext">
        ${synoraQuizIndex === 19 ? "See Final Result" : "Next Question →"}
      </button>
    </div>
  `;
}

function synoraAnswerQuiz(index) {
  if (synoraQuizAnswered) return;

  synoraQuizAnswered = true;

  const q = synoraQuizQuestions[synoraQuizIndex];
  const correct = index === q[2];

  if (correct) synoraQuizScore++;

  document.querySelectorAll("[data-quiz-option]").forEach(button => {
    const optionIndex = Number(button.dataset.quizOption);
    button.disabled = true;

    if (optionIndex === q[2]) {
      button.classList.add("quiz-correct");
    } else if (optionIndex === index) {
      button.classList.add("quiz-wrong");
    }
  });

  const feedback = document.getElementById("quizFeedback");

  feedback.innerHTML = `
    <strong>${correct ? "✓ Correct answer!" : "✗ Incorrect answer."}</strong>
    <p>${synoraEscape(q[3])}</p>
  `;

  feedback.style.color = correct ? "#16a34a" : "#dc2626";

  document.getElementById("quizNext").classList.remove("hidden");
}

function synoraNextQuestion() {
  if (!synoraQuizAnswered) return;

  if (synoraQuizIndex < synoraQuizQuestions.length - 1) {
    synoraQuizIndex++;
    synoraQuizAnswered = false;
    synoraRenderQuizQuestion();
  } else {
    synoraShowQuizResult();
  }
}

function synoraShowQuizResult() {
  synoraResourceLevel = "result";

  const percentage = Math.round((synoraQuizScore / synoraQuizQuestions.length) * 100);
  let message = "Keep practising. You can improve with revision!";

  if (percentage >= 90) message = "Excellent performance! Outstanding work!";
  else if (percentage >= 75) message = "Great work! You have understood most concepts.";
  else if (percentage >= 50) message = "Good effort! Revise the explanations and try again.";

  document.getElementById("resourceBack").textContent = "← Back to modules";

  document.getElementById("resourceView").innerHTML = `
    <div class="resource-heading">
      <p class="eyebrow">QUIZ COMPLETED</p>
      <h1>🏆 Your Result</h1>
      <p>${synoraEscape(synoraCurrentCategory)}</p>
    </div>

    <div class="resource-content quiz-result">
      <h2>${synoraQuizScore} / 20</h2>
      <h3>${percentage}%</h3>
      <p>${synoraEscape(message)}</p>

      <button type="button" class="primary-btn" data-retake-quiz>
        ↻ Retake Quiz
      </button>

      <button type="button" class="resource-secondary" data-back-modules>
        Back to Learning Materials
      </button>
    </div>
  `;
}

function synoraResourceClick(event) {
  const itemCard = event.target.closest("[data-resource-item]");
  const lessonCard = event.target.closest("[data-resource-lesson]");
  const quizButton = event.target.closest("[data-start-quiz]");
  const answerButton = event.target.closest("[data-quiz-option]");
  const nextButton = event.target.closest("#quizNext");
  const retakeButton = event.target.closest("[data-retake-quiz]");
  const backButton = event.target.closest("[data-back-modules]");
  const oldAnswerButton = event.target.closest("[data-old-resource-answer]");

  if (quizButton) {
    synoraStartQuiz();
    return;
  }

  if (answerButton) {
    synoraAnswerQuiz(Number(answerButton.dataset.quizOption));
    return;
  }

  if (nextButton) {
    synoraNextQuestion();
    return;
  }

  if (retakeButton) {
    synoraStartQuiz();
    return;
  }

  if (backButton) {
    synoraResourceLevel = "items";
    synoraRenderResourceItems();
    return;
  }

  if (itemCard) {
    const index = Number(itemCard.dataset.resourceItem);
    synoraCurrentItem = synoraLearningData[synoraCurrentCategory].items[index];

    synoraResourceLevel = "lessons";
    synoraRenderLessons();
    return;
  }

  if (lessonCard) {
    const index = Number(lessonCard.dataset.resourceLesson);
    synoraCurrentLesson = synoraCurrentItem.lessons[index];

    synoraResourceLevel = "lesson";
    synoraRenderLesson();
    return;
  }

  if (oldAnswerButton) {
    const selected = oldAnswerButton.dataset.oldResourceAnswer;
    const feedback = document.getElementById("resourceFeedback");

    if (selected === synoraCurrentLesson.answer) {
      feedback.textContent = "✓ Correct answer! Well done.";
      feedback.style.color = "#16a34a";
    } else {
      feedback.textContent = "Not quite. Try again!";
      feedback.style.color = "#dc2626";
    }
  }
}

/* Resource cards only: club cards are not affected. */
document.addEventListener("click", function(event) {
  const card = event.target.closest("#resources .module-card");
  if (!card) return;

  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation();

  const category = card.querySelector("h3")?.textContent.trim();

  if (category && synoraLearningData[category]) {
    synoraOpenResources(category);
  }
}, true);

console.log("SYNORA Learning Resources + 80 quizzes loaded successfully.");


// =====================================
// SYNORA ACHIEVEMENTS MODULE
// SUPABASE CONNECTED
// =====================================

achievements = [];


// LOAD ACHIEVEMENTS FROM DATABASE
async function loadAchievements() {
  try {
    const token = localStorage.getItem("synora_access_token");

    const response = await fetch(`${API_BASE_URL}/api/achievements`, {
      headers: {
        "Authorization": `Bearer ${token}`
      }
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Could not load achievements.");
    }

    achievements = (result.achievements || []).map(item => ({
      id: item.id,
      studentName: item.student_name || "",
      title: item.title || "",
      category: item.category || "",
      date: item.achievement_date || "",
      description: item.description || ""
    }));

    renderAchievements();

  } catch (error) {
    console.error("Achievements loading error:", error);
    showMessage("achievementMessage", error.message);
  }
}


// STUDENT DROPDOWN
function populateAchievementStudents() {
  // Student name is entered manually.
}


// RENDER ACHIEVEMENTS
function renderAchievements() {
  const studentList = $("achievementList");
  const adminList = $("adminAchievementList");

  if (!studentList || !adminList) return;

  studentList.innerHTML = "";
  adminList.innerHTML = "";

  if (!currentUser) return;

  // STUDENT VIEW
  if (currentUser.role === "student") {
    const myAchievements = achievements.filter(item =>
      item.studentName.trim().toLowerCase() ===
      (currentUser.name || "").trim().toLowerCase()
    );

    studentList.innerHTML = myAchievements.map(item => `
      <div class="content-card">
        <h3>🏆 ${synoraEscape(item.title)}</h3>
        <p><strong>Category:</strong> ${synoraEscape(item.category)}</p>
        <p><strong>Date:</strong> ${synoraEscape(item.date)}</p>
        <p>${synoraEscape(item.description)}</p>
      </div>
    `).join("") || "<p>No achievements added yet. Keep working hard!</p>";
  }


  // ADMIN VIEW
  if (currentUser.role === "admin") {
    adminList.innerHTML = achievements.map(item => `
      <div class="content-card">
        <h3>🏆 ${synoraEscape(item.title)}</h3>

        <p><strong>Student:</strong> ${synoraEscape(item.studentName)}</p>
        <p><strong>Category:</strong> ${synoraEscape(item.category)}</p>
        <p><strong>Date:</strong> ${synoraEscape(item.date)}</p>
        <p>${synoraEscape(item.description)}</p>

        <button
          type="button"
          class="delete-achievement-btn"
          data-id="${item.id}">
          Delete Achievement
        </button>
      </div>
    `).join("") || "<p>No achievements available.</p>";
  }
}


// ADD ACHIEVEMENT
if ($("achievementForm")) {
  $("achievementForm").addEventListener("submit", async event => {
    event.preventDefault();

    if (!currentUser || currentUser.role !== "admin") return;

    const studentName = $("achievementStudent").value.trim();
    const title = $("achievementTitle").value.trim();
    const category = $("achievementCategory").value;
    const date = $("achievementDate").value;
    const description = $("achievementDescription").value.trim();

    if (!studentName || !title || !category) {
      showMessage("achievementMessage", "Please fill in all required fields.");
      return;
    }

    const button = $("achievementForm").querySelector('[type="submit"]');
    button.disabled = true;

    showMessage("achievementMessage", "Saving achievement...");

    try {
      const token = localStorage.getItem("synora_access_token");

      const response = await fetch(`${API_BASE_URL}/api/achievements`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({
          student_name: studentName,
          title,
          category,
          achievement_date: date || null,
          description
        })
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Could not add achievement.");
      }

      $("achievementForm").reset();

      await loadAchievements();

      showMessage(
        "achievementMessage",
        "Achievement added successfully!",
        true
      );

      renderDashboard();

    } catch (error) {
      console.error("Add achievement error:", error);
      showMessage("achievementMessage", error.message);

    } finally {
      button.disabled = false;
    }
  });
}


// DELETE ACHIEVEMENT
if ($("adminAchievementList")) {
  $("adminAchievementList").addEventListener("click", async event => {
    const button = event.target.closest(".delete-achievement-btn");

    if (!button || !currentUser || currentUser.role !== "admin") return;

    if (!confirm("Are you sure you want to delete this achievement?")) {
      return;
    }

    button.disabled = true;

    try {
      const token = localStorage.getItem("synora_access_token");

      const response = await fetch(
        `${API_BASE_URL}/api/achievements/${button.dataset.id}`,
        {
          method: "DELETE",
          headers: {
            "Authorization": `Bearer ${token}`
          }
        }
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Could not delete achievement.");
      }

      await loadAchievements();
      renderDashboard();

    } catch (error) {
      console.error("Delete achievement error:", error);
      alert(error.message);
      button.disabled = false;
    }
  });
}

/* =====================================
   SYNORA AI — GEMINI CONNECTION
===================================== */

const aiForm = document.getElementById("synoraAIChatForm");
const aiInput = document.getElementById("synoraAIInput");
const aiMessages = document.getElementById("synoraAIChatMessages");
const aiSend = document.getElementById("synoraAISend");
const aiClear = document.getElementById("clearAIChat");

function addAIMessage(message, type) {
  const messageBox = document.createElement("div");
  messageBox.className = `synora-ai-message ${type}`;

  if (type === "bot") {
    const avatar = document.createElement("div");
    avatar.className = "ai-message-avatar";
    avatar.textContent = "✦";
    messageBox.appendChild(avatar);
  }

  const content = document.createElement("div");
  content.className = "ai-message-content";
  content.textContent = message;

  messageBox.appendChild(content);
  aiMessages.appendChild(messageBox);
  aiMessages.scrollTop = aiMessages.scrollHeight;

  return messageBox;
}

async function sendToSynoraAI(question) {
  if (!question.trim()) return;

  addAIMessage(question, "user");

synoraAIHistory.push({
  text: question,
  type: "user"
});

saveAIHistory();

 const loadingMessage = addAIMessage("", "bot");

const thinkingContent =
  loadingMessage.querySelector(".ai-message-content");

thinkingContent.innerHTML = `
  <div class="ai-thinking">
    <span></span>
    <span></span>
    <span></span>
  </div>
`;

  aiSend.disabled = true;
  aiInput.disabled = true;

  try {
    const response = await fetch(`${API_BASE_URL}/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        message: question
      })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.reply || "Request failed.");
    }

    const aiReply = data.reply || "I couldn't generate a response.";

synoraAIHistory.push({
  text: aiReply,
  type: "bot"
});

saveAIHistory();

typeAIMessage(
  loadingMessage.querySelector(".ai-message-content"),
  aiReply
);
  } catch (error) {
    console.error("SYNORA AI Error:", error);

    loadingMessage.querySelector(".ai-message-content").textContent =
      "Unable to connect to SYNORA AI. Please check that the Python server is running.";
  } finally {
    aiSend.disabled = false;
    aiInput.disabled = false;
    aiInput.focus();
  }
}

if (aiForm && aiInput && aiMessages && aiSend) {

  aiForm.addEventListener("submit", event => {
    event.preventDefault();

    const question = aiInput.value.trim();
    if (!question) return;

    aiInput.value = "";
    sendToSynoraAI(question);
  });

  document.querySelectorAll(".ai-suggestion").forEach(button => {
    button.addEventListener("click", () => {
      const question = button.dataset.question;
      if (!question || aiSend.disabled) return;

      sendToSynoraAI(question);
    });
  });

 if (aiClear) {
  aiClear.addEventListener("click", () => {
    synoraAIHistory = [];

    localStorage.removeItem(AI_HISTORY_KEY);

    aiMessages.innerHTML = "";

    addAIMessage(
      "Hello! I'm SYNORA AI. What would you like to explore today?",
      "bot"
    );
  });
}
}
/* =====================================
   SYNORA AI — CHAT HISTORY
===================================== */

const AI_HISTORY_KEY = "synora_ai_history";

let synoraAIHistory = [];

try {
  synoraAIHistory = JSON.parse(
    localStorage.getItem(AI_HISTORY_KEY)
  ) || [];
} catch (error) {
  synoraAIHistory = [];
}

function saveAIHistory() {
  localStorage.setItem(
    AI_HISTORY_KEY,
    JSON.stringify(synoraAIHistory)
  );
}

function loadAIHistory() {
  if (!synoraAIHistory.length) return;

  aiMessages.innerHTML = "";

  synoraAIHistory.forEach(message => {
    addAIMessage(message.text, message.type);
  });
}

// Load previous conversations
loadAIHistory();
/* SYNORA AI — TYPING ANIMATION */

function typeAIMessage(element, message) {
  element.textContent = "";

  let index = 0;

  const typing = setInterval(() => {
    element.textContent += message.charAt(index);
    index++;

    aiMessages.scrollTop = aiMessages.scrollHeight;

    if (index >= message.length) {
      clearInterval(typing);
    }
  }, 15);
}