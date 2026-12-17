const SUPABASE_URL = "https://szqcmamafdfjhivmsnaj.supabase.co";

const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_MCx6lVGG7IABbCzY15n_tw_BLZg1aZW";

const supabaseClient = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY
);

// ---------- SUPABASE CLOUD HELPERS ----------
async function requireAuthUser() {
    const { data, error } = await supabaseClient.auth.getUser();
    if (error) throw error;
    if (!data.user) throw new Error("Your session has expired. Please log in again.");
    return data.user;
}

function showCloudError(action, error) {
    console.error(action + " error:", error);
    alert(action + " failed: " + (error?.message || "Please try again."));
}

async function uploadNoteImage(dataUrl, userId) {
    if (!dataUrl || !dataUrl.startsWith("data:")) return null;

    const response = await fetch(dataUrl);
    const blob = await response.blob();
    const extension = (blob.type.split("/")[1] || "jpg").replace("jpeg", "jpg");
    const path = userId + "/" + crypto.randomUUID() + "." + extension;

    const { error } = await supabaseClient.storage
        .from("note-images")
        .upload(path, blob, {
            contentType: blob.type || "image/jpeg",
            upsert: false
        });

    if (error) throw error;
    return path;
}

async function getNoteImageUrl(path) {
    if (!path) return "";

    const { data, error } = await supabaseClient.storage
        .from("note-images")
        .createSignedUrl(path, 3600);

    if (error) {
        console.error("Could not load note image:", error.message);
        return "";
    }

    return data.signedUrl;
}

async function loadCloudData() {
    const user = await requireAuthUser();

    const [taskResult, examResult, noteResult, flashcardResult] = await Promise.all([
        supabaseClient.from("tasks").select("*").eq("user_id", user.id).order("created_at", { ascending: false }),
        supabaseClient.from("exams").select("*").eq("user_id", user.id).order("created_at", { ascending: false }),
        supabaseClient.from("notes").select("*").eq("user_id", user.id).order("updated_at", { ascending: false }),
        supabaseClient.from("flashcards").select("*").eq("user_id", user.id).order("created_at", { ascending: false })
    ]);

    for (const result of [taskResult, examResult, noteResult, flashcardResult]) {
        if (result.error) throw result.error;
    }

    tasks = (taskResult.data || []).map(row => ({
        id: row.id,
        name: row.title,
        subject: row.subject || "",
        deadline: row.due_date || "",
        completed: !!row.is_done
    }));

    exams = (examResult.data || []).map(row => ({
        id: row.id,
        name: row.name,
        subject: row.subject || "",
        type: row.exam_type || "Exam",
        date: row.exam_date || "",
        time: (row.exam_time || "00:00").slice(0, 5)
    }));

    notes = await Promise.all((noteResult.data || []).map(async row => ({
        id: row.id,
        title: row.title,
        subject: row.subject || "",
        body: row.content || "",
        imagePath: row.image_path || "",
        image: await getNoteImageUrl(row.image_path),
        createdAt: row.created_at,
        updatedAt: row.updated_at
    })));

    flashcards = (flashcardResult.data || []).map(row => ({
        id: row.id,
        subject: row.subject || "",
        front: row.question,
        back: row.answer
    }));

    currentFlashcardIndex = 0;
    flashcardShowingAnswer = false;
}

async function registerUser(name, email, password) {
    return await supabaseClient.auth.signUp({
        email: email,
        password: password,
        options: {
            emailRedirectTo: window.location.origin,
            data: {
                display_name: name
            }
        }
    });
}

async function loginUser(email, password) {
    return await supabaseClient.auth.signInWithPassword({
        email: email,
        password: password
    });
}

async function logoutUser() {
    return await supabaseClient.auth.signOut();
}

async function getSupabaseAuthUser() {
    const { data, error } = await supabaseClient.auth.getUser();

    if (error) {
        console.error("Unable to get Supabase user:", error.message);
        return null;
    }

    return data.user;
}

function syncLocalProfileFromAuth(authUser) {
    if (!authUser || !authUser.email) return;

    const email = authUser.email.toLowerCase();
    const users = getUsers();
    let localUser = users.find(user => user.email === email);

    if (!localUser) {
        localUser = {
            name: authUser.user_metadata?.display_name || email.split("@")[0],
            email: email,
            bio: "",
            picture: ""
        };

        users.push(localUser);
    } else {
        localUser.name = localUser.name || authUser.user_metadata?.display_name || email.split("@")[0];

        if (typeof localUser.bio !== "string") localUser.bio = "";
        if (typeof localUser.picture !== "string") localUser.picture = "";

        delete localUser.password;
    }

    localStorage.setItem("studyUsers", JSON.stringify(users));
    localStorage.setItem("currentUser", email);
}

async function saveNote(title, subject, content) {
    const user = await getSupabaseAuthUser();

    if (!user) {
        alert("Please log in first.");
        return;
    }

    const { error } = await supabaseClient
        .from("notes")
        .insert({
            user_id: user.id,
            title: title,
            subject: subject,
            content: content
        });

    if (error) {
        alert(error.message);
        return;
    }

    alert("Note saved successfully!");
}

async function saveFlashcard(subject, question, answer) {
    const user = await getSupabaseAuthUser();

    if (!user) return;

    const { error } = await supabaseClient
        .from("flashcards")
        .insert({
            user_id: user.id,
            subject: subject,
            question: question,
            answer: answer
        });

    if (error) {
        alert(error.message);
        return;
    }

    alert("Flashcard saved!");
}

async function saveTask(title, dueDate) {
    const user = await getSupabaseAuthUser();

    if (!user) return;

    const { error } = await supabaseClient
        .from("tasks")
        .insert({
            user_id: user.id,
            title: title,
            due_date: dueDate
        });

    if (error) {
        alert(error.message);
        return;
    }

    alert("Task saved!");
}

// STUDYMATE - MAIN JAVASCRIPT

let tasks = [];
let exams = [];
let notes = [];
let flashcards = [];

let editingNoteId = null;
let selectedNoteImage = "";

let currentFlashcardIndex = 0;
let flashcardShowingAnswer = false;

let calendarDate = new Date();

let timerInterval = null;
let timeLeft = 25 * 60;

// ---------- GENERAL HELPERS ----------

function getCurrentUserEmail() {
    return localStorage.getItem("currentUser");
}

function getUsers() {
    return JSON.parse(localStorage.getItem("studyUsers")) || [];
}

function getCurrentUser() {
    const email = getCurrentUserEmail();
    return getUsers().find(user => user.email === email);
}

function formatDate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
}

// ---------- PAGE NAVIGATION ----------

function showLogin() {
    document.getElementById("loginPage").classList.remove("hidden");
    document.getElementById("registerPage").classList.add("hidden");
    document.getElementById("dashboardPage").classList.add("hidden");
}

function showRegister() {
    document.getElementById("loginPage").classList.add("hidden");
    document.getElementById("registerPage").classList.remove("hidden");
    document.getElementById("dashboardPage").classList.add("hidden");
}
function hideAllContentSections() {
    ["dashboardContent", "profileContent", "notesContent", "flashcardsContent"].forEach(id => {
        document.getElementById(id).classList.add("hidden");
    });
    ["dashboardNav", "profileNav", "notesNav", "flashcardsNav"].forEach(id => {
        document.getElementById(id).classList.remove("active");
    });
}

function showDashboard() {
    hideAllContentSections();
    document.getElementById("dashboardContent").classList.remove("hidden");
    document.getElementById("dashboardNav").classList.add("active");
    displayTasks();
    updateStats();
    displayCalendar();
    displayExams();
}

function showProfile() {
    hideAllContentSections();
    document.getElementById("profileContent").classList.remove("hidden");
    document.getElementById("profileNav").classList.add("active");
    loadProfile();
}

function showNotes() {
    hideAllContentSections();
    document.getElementById("notesContent").classList.remove("hidden");
    document.getElementById("notesNav").classList.add("active");
    displayNotes();
}

function showFlashcards() {
    hideAllContentSections();
    document.getElementById("flashcardsContent").classList.remove("hidden");
    document.getElementById("flashcardsNav").classList.add("active");
    displayFlashcards();
}

function showFeedback() {
    hideAllContentSections();
    document.getElementById("feedbackContent").classList.remove("hidden");
    document.getElementById("feedbackNav").classList.add("active");
}

async function openDashboard() {
    const email = getCurrentUserEmail();
    const user = getCurrentUser();
    if (!email || !user) {
        localStorage.removeItem("currentUser");
        showLogin();
        return;
    }
    document.getElementById("loginPage").classList.add("hidden");
    document.getElementById("registerPage").classList.add("hidden");
    document.getElementById("dashboardPage").classList.remove("hidden");
    document.getElementById("welcomeMessage").textContent = "Welcome, " + user.name + "!";
    try {
        await loadCloudData();
        showDashboard();
        updateTimerDisplay();
        updateTopProfile();
    } catch (error) {
        showCloudError("Loading your cloud data", error);
        showDashboard();
        updateTimerDisplay();
        updateTopProfile();
    }
}

async function logout() {
    const { error } = await logoutUser();

    if (error) {
        alert("Unable to log out: " + error.message);
        return;
    }

    localStorage.removeItem("currentUser");
    stopTimer();

    tasks = [];
    exams = [];
    notes = [];
    flashcards = [];

    showLogin();
}

// ---------- REGISTRATION ----------

document.getElementById("registerForm").addEventListener("submit", async function(event) {
    event.preventDefault();

    const name = document.getElementById("regName").value.trim();
    const email = document.getElementById("regEmail").value.trim().toLowerCase();
    const password = document.getElementById("regPassword").value;
    const confirmPassword = document.getElementById("confirmPassword").value;

    if (!name || !email || !password) {
        alert("Please complete all registration fields.");
        return;
    }

    if (password !== confirmPassword) {
        alert("Passwords do not match.");
        return;
    }

    if (password.length < 6) {
        alert("Your password must contain at least 6 characters.");
        return;
    }

    const submitButton = this.querySelector('button[type="submit"]');
    if (submitButton) submitButton.disabled = true;

    try {
        const { data, error } = await registerUser(name, email, password);

        if (error) {
            console.error("Supabase registration error:", error);
            alert("Registration failed: " + error.message);
            return;
        }

        // An empty identities array can mean this email is already registered.
        if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
            alert("An account with this email may already exist. Try logging in instead.");
            return;
        }

        this.reset();

        if (data.session && data.user) {
            syncLocalProfileFromAuth(data.user);
            alert("Your account has been created successfully!");
            await openDashboard();
        } else {
            alert("Registration request submitted! Please check your email and click the confirmation link. After confirming, return to this website and log in.");
            showLogin();
        }
    } catch (err) {
        console.error("Unexpected registration error:", err);
        alert("Something went wrong during registration. Check your internet connection and try again.");
    } finally {
        if (submitButton) submitButton.disabled = false;
    }
});

// ---------- LOGIN ----------

document.getElementById("loginForm").addEventListener("submit", async function(event) {
    event.preventDefault();

    const email = document.getElementById("loginEmail").value.trim().toLowerCase();
    const password = document.getElementById("loginPassword").value;

    if (!email || !password) {
        alert("Please enter your email and password.");
        return;
    }

    const submitButton = this.querySelector('button[type="submit"]');
    if (submitButton) submitButton.disabled = true;

    try {
        const { data, error } = await loginUser(email, password);

        if (error) {
            console.error("Supabase login error:", error);
            alert("Login failed: " + error.message);
            return;
        }

        if (!data.user) {
            alert("Login could not be completed. Please try again.");
            return;
        }

        syncLocalProfileFromAuth(data.user);
        this.reset();
        openDashboard();
    } catch (err) {
        console.error("Unexpected login error:", err);
        alert("Something went wrong while logging in. Check your internet connection and try again.");
    } finally {
        if (submitButton) submitButton.disabled = false;
    }
});

// ---------- CUSTOM PROFILE ----------

function loadProfile() {
    const user = getCurrentUser();

    if (!user) return;

    document.getElementById("profileName").value = user.name || "";
    document.getElementById("profileEmail").value = user.email || "";
    document.getElementById("profileBio").value = user.bio || "";

    displayProfilePicture(user.picture || "");
}

function displayProfilePicture(picture) {
    const initial = document.getElementById("profileInitial");
    const preview = document.getElementById("profileImagePreview");
    const topInitial = document.getElementById("topProfileInitial");

    const user = getCurrentUser();

    const letter = user && user.name
        ? user.name.charAt(0).toUpperCase()
        : "S";

    if (picture) {
        preview.src = picture;
        preview.classList.remove("hidden");
        initial.classList.add("hidden");

        topInitial.innerHTML = "";

        const image = document.createElement("img");
        image.src = picture;
        image.alt = "Profile picture";

        topInitial.appendChild(image);
    } else {
        preview.removeAttribute("src");
        preview.classList.add("hidden");

        initial.textContent = letter;
        initial.classList.remove("hidden");

        topInitial.textContent = letter;
    }
}

function updateTopProfile() {
    const user = getCurrentUser();

    if (!user) return;

    displayProfilePicture(user.picture || "");
}
document.getElementById("profileImage").addEventListener("change", function() {
    const file = this.files[0];

    if (!file) return;

    if (!file.type.startsWith("image/")) {
        alert("Please choose an image file.");
        this.value = "";
        return;
    }

    const reader = new FileReader();

    reader.onload = function(event) {
        const user = getCurrentUser();

        if (!user) return;

        user.picture = event.target.result;

        displayProfilePicture(user.picture);
    };

    reader.readAsDataURL(file);
});

document.getElementById("profileForm").addEventListener("submit", function(event) {
    event.preventDefault();

    const users = getUsers();
    const email = getCurrentUserEmail();

    const userIndex = users.findIndex(user => user.email === email);

    if (userIndex === -1) return;

    users[userIndex].name =
        document.getElementById("profileName").value.trim();

    users[userIndex].bio =
        document.getElementById("profileBio").value.trim();

    const preview = document.getElementById("profileImagePreview");

    if (!preview.classList.contains("hidden") &&
        preview.src.startsWith("data:")) {
        users[userIndex].picture = preview.src;
    }

    localStorage.setItem("studyUsers", JSON.stringify(users));

    document.getElementById("welcomeMessage").textContent =
        "Welcome, " + users[userIndex].name + "!";

    updateTopProfile();

    alert("Profile saved successfully.");
});

// ---------- TASK MANAGER ----------

async function loadTasks() {
    const user = await requireAuthUser();
    const { data, error } = await supabaseClient.from("tasks").select("*").eq("user_id", user.id);
    if (error) throw error;
    tasks = (data || []).map(row => ({ id: row.id, name: row.title, subject: row.subject || "", deadline: row.due_date || "", completed: !!row.is_done }));
}

document.getElementById("taskForm").addEventListener("submit", async function(event) {
    event.preventDefault();
    const name = document.getElementById("taskName").value.trim();
    const subject = document.getElementById("subject").value.trim();
    const deadline = document.getElementById("deadline").value;
    if (!name || !subject || !deadline) {
        alert("Please complete all task details.");
        return;
    }
    try {
        const user = await requireAuthUser();
        const { data, error } = await supabaseClient.from("tasks").insert({
            user_id: user.id, title: name, subject, due_date: deadline, is_done: false
        }).select().single();
        if (error) throw error;
        tasks.push({ id: data.id, name: data.title, subject: data.subject || "", deadline: data.due_date || "", completed: !!data.is_done });
        displayTasks(); updateStats(); displayCalendar(); this.reset();
    } catch (error) { showCloudError("Saving task", error); }
});

function displayTasks() {
    const taskList = document.getElementById("taskList");

    if (!taskList) return;

    taskList.innerHTML = "";

    if (tasks.length === 0) {
        taskList.innerHTML =
            '<p class="empty-message">No tasks yet. Add your first study task!</p>';
        return;
    }

    const sortedTasks = [...tasks].sort((a, b) => {
        if (a.completed !== b.completed) {
            return a.completed ? 1 : -1;
        }

        return a.deadline.localeCompare(b.deadline);
    });

    sortedTasks.forEach(task => {
        const item = document.createElement("div");

        item.className = "task-item" +
            (task.completed ? " completed" : "");

        const checkbox = document.createElement("input");

        checkbox.type = "checkbox";
        checkbox.className = "task-check";
        checkbox.checked = task.completed;

        checkbox.addEventListener("change", function() {
            toggleTask(task.id);
        });

        const info = document.createElement("div");
        info.className = "task-info";

        const title = document.createElement("h4");
        title.textContent = task.name;

        const description = document.createElement("p");
        description.textContent =
            task.subject + " • Due " + task.deadline;

        info.append(title, description);

        const deleteButton = document.createElement("button");

        deleteButton.className = "delete-btn";
        deleteButton.textContent = "Delete";

        deleteButton.addEventListener("click", function() {
            deleteTask(task.id);
        });

        item.append(checkbox, info, deleteButton);

        taskList.appendChild(item);
    });
}

async function toggleTask(id) {
    const task = tasks.find(item => item.id === id);
    if (!task) return;
    const newValue = !task.completed;
    try {
        const user = await requireAuthUser();
        const { error } = await supabaseClient.from("tasks").update({ is_done: newValue }).eq("id", id).eq("user_id", user.id);
        if (error) throw error;
        task.completed = newValue;
        displayTasks(); updateStats(); displayCalendar();
    } catch (error) { showCloudError("Updating task", error); }
}

async function deleteTask(id) {
    try {
        const user = await requireAuthUser();
        const { error } = await supabaseClient.from("tasks").delete().eq("id", id).eq("user_id", user.id);
        if (error) throw error;
        tasks = tasks.filter(task => task.id !== id);
        displayTasks(); updateStats(); displayCalendar();
    } catch (error) { showCloudError("Deleting task", error); }
}

function updateStats() {
    document.getElementById("totalTasks").textContent = tasks.length;

    const completed = tasks.filter(task => task.completed).length;

    document.getElementById("completedTasks").textContent = completed;

    document.getElementById("pendingTasks").textContent =
        tasks.length - completed;
}

// ---------- WEEKLY CALENDAR ----------

function changeWeek(amount) {
    calendarDate.setDate(calendarDate.getDate() + amount * 7);

    displayCalendar();
}

function displayCalendar() {
    const calendar = document.getElementById("weeklyCalendar");
    const weekLabel = document.getElementById("weekLabel");

    if (!calendar || !weekLabel) return;

    calendar.innerHTML = "";

    const startDate = new Date(calendarDate);

    startDate.setHours(0, 0, 0, 0);

    const dayOfWeek = startDate.getDay();

    const offset = dayOfWeek === 0
        ? -6
        : 1 - dayOfWeek;

    startDate.setDate(startDate.getDate() + offset);

    const endDate = new Date(startDate);

    endDate.setDate(endDate.getDate() + 6);

    const startLabel = startDate.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric"
    });

    const endLabel = endDate.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric"
    });

    weekLabel.textContent = startLabel + " - " + endLabel;

    const today = formatDate(new Date());

    for (let index = 0; index < 7; index++) {
        const currentDate = new Date(startDate);

        currentDate.setDate(startDate.getDate() + index);
                const dateString = formatDate(currentDate);

        const dayBox = document.createElement("div");

        dayBox.className = "calendar-day";

        if (dateString === today) {
            dayBox.classList.add("today");
        }

        const heading = document.createElement("h4");

        heading.textContent = currentDate.toLocaleDateString(
            "en-US",
            { weekday: "short" }
        );

        const dateText = document.createElement("small");

        dateText.textContent = currentDate.toLocaleDateString(
            "en-US",
            { month: "short", day: "numeric" }
        );

        dayBox.append(heading, dateText);

        const dayTasks = tasks.filter(task =>
            task.deadline === dateString
        );

        if (dayTasks.length === 0) {
            const empty = document.createElement("p");

            empty.className = "no-calendar-task";
            empty.textContent = "No tasks";

            dayBox.appendChild(empty);
        } else {
            dayTasks.forEach(task => {
                const taskBox = document.createElement("div");

                taskBox.className = "calendar-task";

                taskBox.textContent =
                    task.name + (task.completed ? " ✓" : "");

                dayBox.appendChild(taskBox);
            });
        }

        calendar.appendChild(dayBox);
    }
}

// ---------- EXAM AND QUIZ COUNTDOWN ----------

async function loadExams() {
    const user = await requireAuthUser();
    const { data, error } = await supabaseClient.from("exams").select("*").eq("user_id", user.id);
    if (error) throw error;
    exams = (data || []).map(row => ({ id: row.id, name: row.name, subject: row.subject || "", type: row.exam_type || "Exam", date: row.exam_date || "", time: (row.exam_time || "00:00").slice(0, 5) }));
}

document.getElementById("examForm").addEventListener("submit", async function(event) {
    event.preventDefault();
    const name = document.getElementById("examName").value.trim();
    const subject = document.getElementById("examSubject").value.trim();
    const type = document.getElementById("examType").value;
    const date = document.getElementById("examDate").value;
    const time = document.getElementById("examTime").value;
    if (!name || !subject || !date || !time) {
        alert("Please complete all exam details.");
        return;
    }
    const examDateTime = new Date(date + "T" + time);
    if (isNaN(examDateTime.getTime()) || examDateTime <= new Date()) {
        alert("Please select a future date and time.");
        return;
    }
    try {
        const user = await requireAuthUser();
        const { data, error } = await supabaseClient.from("exams").insert({
            user_id: user.id, name, subject, exam_type: type, exam_date: date, exam_time: time
        }).select().single();
        if (error) throw error;
        exams.push({ id: data.id, name: data.name, subject: data.subject || "", type: data.exam_type || "Exam", date: data.exam_date, time: (data.exam_time || time).slice(0, 5) });
        displayExams(); this.reset();
    } catch (error) { showCloudError("Saving exam", error); }
});

function displayExams() {
    const examList = document.getElementById("examList");

    if (!examList) return;

    examList.innerHTML = "";

    const now = new Date();

    const upcomingExams = exams
        .filter(exam =>
            new Date(exam.date + "T" + exam.time) > now
        )
        .sort((a, b) =>
            new Date(a.date + "T" + a.time) -
            new Date(b.date + "T" + b.time)
        );

    if (upcomingExams.length === 0) {
        examList.innerHTML =
            '<p class="empty-message">No upcoming exams or quizzes.</p>';
        return;
    }

    upcomingExams.forEach(exam => {
        const item = document.createElement("div");

        item.className = "exam-item";

        const details = document.createElement("div");

        details.className = "exam-details";

        const title = document.createElement("h4");

        title.textContent = exam.name;

        const subject = document.createElement("p");

        subject.textContent = exam.subject + " | " + exam.type;

        const date = document.createElement("p");

        const examDate = new Date(exam.date + "T" + exam.time);

        date.textContent = examDate.toLocaleString([], {
            dateStyle: "medium",
            timeStyle: "short"
        });

        details.append(title, subject, date);

        const countdown = document.createElement("div");

        countdown.className = "exam-countdown";
        countdown.id = "countdown-" + exam.id;

        const deleteButton = document.createElement("button");

        deleteButton.className = "delete-btn";
        deleteButton.textContent = "Delete";

        deleteButton.addEventListener("click", function() {
            deleteExam(exam.id);
        });

        item.append(details, countdown, deleteButton);

        examList.appendChild(item);
    });

    updateExamCountdowns();
}

function updateExamCountdowns() {
    const now = new Date();

    exams.forEach(exam => {
        const countdown = document.getElementById(
            "countdown-" + exam.id
        );

        if (!countdown) return;

        const targetTime = new Date(
            exam.date + "T" + exam.time
        );

        const difference = targetTime.getTime() - now.getTime();

        if (difference <= 0) {
            countdown.textContent = "Started!";
            countdown.classList.add("started");
            return;
        }

        const totalSeconds = Math.floor(difference / 1000);

        const days = Math.floor(totalSeconds / 86400);

        const hours = Math.floor((totalSeconds % 86400) / 3600);

        const minutes = Math.floor((totalSeconds % 3600) / 60);

        const seconds = totalSeconds % 60;

        countdown.textContent =
            days + "d " +
            String(hours).padStart(2, "0") + "h " +
            String(minutes).padStart(2, "0") + "m " +
            String(seconds).padStart(2, "0") + "s";

        countdown.classList.remove("started");
    });
}

async function deleteExam(id) {
    try {
        const user = await requireAuthUser();
        const { error } = await supabaseClient.from("exams").delete().eq("id", id).eq("user_id", user.id);
        if (error) throw error;
        exams = exams.filter(exam => exam.id !== id);
        displayExams();
    } catch (error) { showCloudError("Deleting exam", error); }
}

// Update countdown every second.
setInterval(updateExamCountdowns, 1000);


// ---------- MY NOTES ----------
async function loadNotes() {
    const user = await requireAuthUser();
    const { data, error } = await supabaseClient.from("notes").select("*").eq("user_id", user.id);
    if (error) throw error;
    notes = await Promise.all((data || []).map(async row => ({
        id: row.id, title: row.title, subject: row.subject || "", body: row.content || "",
        imagePath: row.image_path || "", image: await getNoteImageUrl(row.image_path),
        createdAt: row.created_at, updatedAt: row.updated_at
    })));
}

document.getElementById("noteImage").addEventListener("change", function() {
    const file = this.files[0];
    const preview = document.getElementById("noteImagePreview");

    if (!file) {
        selectedNoteImage = "";
        preview.classList.add("hidden");
        preview.removeAttribute("src");
        return;
    }

    if (!file.type.startsWith("image/")) {
        alert("Please choose an image file.");
        this.value = "";
        return;
    }

    if (file.size > 2 * 1024 * 1024) {
        alert("Please choose an image smaller than 2 MB so your notes can be saved reliably.");
        this.value = "";
        return;
    }

    const reader = new FileReader();

    reader.onload = event => {
        selectedNoteImage = event.target.result;
        preview.src = selectedNoteImage;
        preview.classList.remove("hidden");
    };

    reader.readAsDataURL(file);
});
document.getElementById("noteForm").addEventListener("submit", async function(event) {
    event.preventDefault();

    const title = document.getElementById("noteTitle").value.trim();
    const subject = document.getElementById("noteSubject").value.trim();
    const body = document.getElementById("noteBody").value.trim();

    if (!title || !subject || !body) {
        alert("Please complete all note details.");
        return;
    }

    try {
        const user = await requireAuthUser();

        let imagePath = "";

        if (editingNoteId !== null) {
            const oldNote = notes.find(note => note.id === editingNoteId);
            imagePath = oldNote ? oldNote.imagePath || "" : "";
        }

        if (selectedNoteImage instanceof File) {
            imagePath = await uploadNoteImage(selectedNoteImage, user.id);
        }

        if (editingNoteId !== null) {
            const { error } = await supabaseClient
                .from("notes")
                .update({
                    title,
                    subject,
                    content: body,
                    image_path: imagePath,
                    updated_at: new Date().toISOString()
                })
                .eq("id", editingNoteId)
                .eq("user_id", user.id);

            if (error) throw error;
        } else {
            const { error } = await supabaseClient
                .from("notes")
                .insert({
                    user_id: user.id,
                    title,
                    subject,
                    content: body,
                    image_path: imagePath
                });

            if (error) throw error;
        }

        await loadNotes();

        this.reset();
        cancelNoteEdit();
        displayNotes();

        alert("Note saved successfully!");
    } catch (error) {
        showCloudError("Saving note", error);
    }
});

document.getElementById("noteSubjectFilter").addEventListener("change", displayNotes);

function displayNotes() {
    const list = document.getElementById("notesList");
    const filter = document.getElementById("noteSubjectFilter");

    if (!list || !filter) return;

    const selected = filter.value;

    const subjects = [
        ...new Set(notes.map(note => note.subject).filter(Boolean))
    ].sort((a, b) => a.localeCompare(b));

    filter.innerHTML = '<option value="all">All subjects</option>';

    subjects.forEach(subject => {
        const option = document.createElement("option");
        option.value = subject;
        option.textContent = subject;
        filter.appendChild(option);
    });

    filter.value = subjects.includes(selected) ? selected : "all";

    const suggestions = document.getElementById("noteSubjectSuggestions");

    if (suggestions) {
        suggestions.innerHTML = "";

        subjects.forEach(subject => {
            const option = document.createElement("option");
            option.value = subject;
            suggestions.appendChild(option);
        });
    }

    list.innerHTML = "";

    const visibleNotes = notes.filter(note =>
        filter.value === "all" || note.subject === filter.value
    );

    if (visibleNotes.length === 0) {
        list.innerHTML =
            '<p class="empty-message">No notes found for this subject. Create a note to get started.</p>';
        return;
    }

    visibleNotes.forEach(note => {
        const item = document.createElement("article");
        item.className = "note-item";

        const title = document.createElement("h3");
        title.textContent = note.title;

        const meta = document.createElement("p");
        meta.className = "note-meta";
        meta.textContent = note.subject;

        const body = document.createElement("p");
        body.className = "note-body";
        body.textContent = note.body;

        item.append(title, meta, body);

        if (note.image) {
            const image = document.createElement("img");
            image.className = "note-attachment";
            image.src = note.image;
            image.alt = "Picture attached to " + note.title;
            item.appendChild(image);
        }

        const actions = document.createElement("div");
        actions.className = "note-actions";

        const edit = document.createElement("button");
        edit.className = "secondary-btn";
        edit.textContent = "Edit";
        edit.addEventListener("click", () => editNote(note.id));

        const remove = document.createElement("button");
        remove.className = "delete-btn";
        remove.textContent = "Delete";
        remove.addEventListener("click", () => deleteNote(note.id));

        actions.append(edit, remove);
        item.appendChild(actions);

        list.appendChild(item);
    });
}

function editNote(id) {
    const note = notes.find(item => item.id === id);

    if (!note) return;

    editingNoteId = id;
    selectedNoteImage = "";

    document.getElementById("noteTitle").value = note.title;
    document.getElementById("noteSubject").value = note.subject;
    document.getElementById("noteBody").value = note.body;

    document.getElementById("noteFormHeading").textContent = "Edit Note";
    document.getElementById("saveNoteButton").textContent = "Update Note";
    document.getElementById("cancelNoteEdit").classList.remove("hidden");

    const preview = document.getElementById("noteImagePreview");

    if (note.image) {
        preview.src = note.image;
        preview.classList.remove("hidden");
    } else {
        preview.classList.add("hidden");
        preview.removeAttribute("src");
    }

    document.getElementById("noteForm").scrollIntoView({
        behavior: "smooth",
        block: "start"
    });
}

function cancelNoteEdit() {
    editingNoteId = null;
    selectedNoteImage = "";

    document.getElementById("noteForm").reset();

    document.getElementById("noteFormHeading").textContent = "Create a Note";
    document.getElementById("saveNoteButton").textContent = "Save Note";

    document.getElementById("cancelNoteEdit").classList.add("hidden");

    const preview = document.getElementById("noteImagePreview");

    preview.classList.add("hidden");
    preview.removeAttribute("src");
}

async function deleteNote(id) {
    if (!confirm("Delete this note?")) return;

    try {
        const user = await requireAuthUser();

        const { error } = await supabaseClient
            .from("notes")
            .delete()
            .eq("id", id)
            .eq("user_id", user.id);

        if (error) throw error;

        notes = notes.filter(note => note.id !== id);

        if (editingNoteId === id) {
            cancelNoteEdit();
        }

        displayNotes();
    } catch (error) {
        showCloudError("Deleting note", error);
    }
}
// ---------- FLASHCARDS ----------

async function loadFlashcards() {
    const user = await requireAuthUser();

    const { data, error } = await supabaseClient
        .from("flashcards")
        .select("*")
        .eq("user_id", user.id);

    if (error) throw error;

    flashcards = (data || []).map(row => ({
        id: row.id,
        subject: row.subject || "",
        front: row.question,
        back: row.answer
    }));

    currentFlashcardIndex = 0;
    flashcardShowingAnswer = false;
}

function toggleFlashcardForm(forceState) {
    const formCard = document.getElementById("flashcardFormCard");

    const shouldShow = typeof forceState === "boolean"
        ? forceState
        : formCard.classList.contains("hidden");

    formCard.classList.toggle("hidden", !shouldShow);

    if (shouldShow) {
        document.getElementById("flashcardSubject").focus();
    }
}

document.getElementById("flashcardForm").addEventListener("submit", async function(event) {
    event.preventDefault();

    const subject = document.getElementById("flashcardSubject").value.trim();
    const front = document.getElementById("flashcardFront").value.trim();
    const back = document.getElementById("flashcardBack").value.trim();

    if (!subject || !front || !back) {
        alert("Please complete all flashcard details.");
        return;
    }

    try {
        const user = await requireAuthUser();

        const { data, error } = await supabaseClient
            .from("flashcards")
            .insert({
                user_id: user.id,
                subject,
                question: front,
                answer: back
            })
            .select()
            .single();

        if (error) throw error;

        flashcards.push({
            id: data.id,
            subject: data.subject || "",
            front: data.question,
            back: data.answer
        });

        this.reset();

        toggleFlashcardForm(false);

        currentFlashcardIndex = flashcards.length - 1;
        flashcardShowingAnswer = false;

        displayFlashcards();
    } catch (error) {
        showCloudError("Saving flashcard", error);
    }
});

document.getElementById("flashcardSubjectFilter").addEventListener("change", function() {
    currentFlashcardIndex = 0;
    flashcardShowingAnswer = false;
    displayFlashcards();
});

function getVisibleFlashcards() {
    const selected = document.getElementById("flashcardSubjectFilter").value;

    return flashcards.filter(card =>
        selected === "all" || card.subject === selected
    );
}

function displayFlashcards() {
    const filter = document.getElementById("flashcardSubjectFilter");
    const selected = filter.value;

    const subjects = [
        ...new Set(flashcards.map(card => card.subject).filter(Boolean))
    ].sort((a, b) => a.localeCompare(b));

    filter.innerHTML = '<option value="all">All subjects</option>';

    subjects.forEach(subject => {
        const option = document.createElement("option");
        option.value = subject;
        option.textContent = subject;
        filter.appendChild(option);
    });

    filter.value = subjects.includes(selected) ? selected : "all";

    const visible = getVisibleFlashcards();

    const area = document.getElementById("flashcardArea");
    const counter = document.getElementById("flashcardCounter");
    const previous = document.getElementById("previousFlashcard");
    const next = document.getElementById("nextFlashcard");
    const manage = document.getElementById("flashcardManageList");

    area.innerHTML = "";
    manage.innerHTML = "";

    if (visible.length === 0) {
        area.innerHTML =
            '<p class="empty-message">No flashcards for this subject yet. Click “Create Flashcard” to add one.</p>';

        counter.textContent = "0 / 0";
        previous.disabled = true;
        next.disabled = true;
        return;
    }

    if (currentFlashcardIndex >= visible.length) {
        currentFlashcardIndex = 0;
    }

    if (currentFlashcardIndex < 0) {
        currentFlashcardIndex = visible.length - 1;
    }

    const card = visible[currentFlashcardIndex];

    const cardButton = document.createElement("button");
    cardButton.type = "button";
    cardButton.className = "flashcard";
    cardButton.setAttribute("aria-label", "Flashcard. Click to flip.");

    const label = document.createElement("span");
    label.className = "flashcard-label";
    label.textContent = flashcardShowingAnswer ? "Answer" : "Question";

    const text = document.createElement("span");
    text.className = "flashcard-text";
    text.textContent = flashcardShowingAnswer ? card.back : card.front;

    const hint = document.createElement("span");
    hint.className = "flashcard-hint";
    hint.textContent = "Click to " +
        (flashcardShowingAnswer ? "see the question" : "reveal the answer");

    cardButton.append(label, text, hint);

    cardButton.addEventListener("click", () => {
        flashcardShowingAnswer = !flashcardShowingAnswer;
        displayFlashcards();
    });

    area.appendChild(cardButton);

    counter.textContent =
        (currentFlashcardIndex + 1) + " / " + visible.length;

    previous.disabled = visible.length < 2;
    next.disabled = visible.length < 2;

    visible.forEach(item => {
        const row = document.createElement("div");
        row.className = "flashcard-manage-item";

        const description = document.createElement("p");
        description.textContent = item.subject + " — " + item.front;

        const remove = document.createElement("button");
        remove.className = "delete-btn";
        remove.textContent = "Delete";

        remove.addEventListener("click", () => deleteFlashcard(item.id));

        row.append(description, remove);
        manage.appendChild(row);
    });
}

function changeFlashcard(amount) {
    const visible = getVisibleFlashcards();

    if (!visible.length) return;

    currentFlashcardIndex =
        (currentFlashcardIndex + amount + visible.length) % visible.length;

    flashcardShowingAnswer = false;

    displayFlashcards();
}

async function deleteFlashcard(id) {
    if (!confirm("Delete this flashcard?")) return;

    try {
        const user = await requireAuthUser();

        const { error } = await supabaseClient
            .from("flashcards")
            .delete()
            .eq("id", id)
            .eq("user_id", user.id);

        if (error) throw error;

        flashcards = flashcards.filter(card => card.id !== id);

        currentFlashcardIndex = 0;
        flashcardShowingAnswer = false;

        displayFlashcards();
    } catch (error) {
        showCloudError("Deleting flashcard", error);
    }
}


document.getElementById("feedbackForm").addEventListener("submit", async function(event) {
    event.preventDefault();

    const rating = Number(document.getElementById("feedbackRating").value);
    const category = document.getElementById("feedbackCategory").value;
    const message = document.getElementById("feedbackMessage").value.trim();

    if (!rating || !category || !message) {
        alert("Please complete all feedback details.");
        return;
    }

    try {
        const user = await requireAuthUser();

        const { error } = await supabaseClient
            .from("feedback")
            .insert({
                user_id: user.id,
                rating: rating,
                category: category,
                message: message
            });

        if (error) throw error;

        this.reset();

        alert("Thank you! Your feedback has been submitted.");

    } catch (error) {
        showCloudError("Saving feedback", error);
    }
});

// ---------- STUDY TIMER ----------

function updateTimerDisplay() {
    const minutes = Math.floor(timeLeft / 60);
    const seconds = timeLeft % 60;

    document.getElementById("timerDisplay").textContent =
        String(minutes).padStart(2, "0") + ":" +
        String(seconds).padStart(2, "0");
}

function startTimer() {
    if (timerInterval) return;

    timerInterval = setInterval(function() {
        if (timeLeft > 0) {
            timeLeft--;
            updateTimerDisplay();
        } else {
            stopTimer();
            alert("Study session finished! Take a short break.");
        }
    }, 1000);
}

function stopTimer() {
    if (timerInterval) {
        clearInterval(timerInterval);
        timerInterval = null;
    }
}

function resetTimer() {
    stopTimer();

    timeLeft = 25 * 60;

    updateTimerDisplay();
}


// ---------- INITIALIZE WEBSITE ----------

async function initializeWebsite() {
    try {
        const { data, error } = await supabaseClient.auth.getSession();

        if (error) {
            console.error("Unable to restore Supabase session:", error.message);
            localStorage.removeItem("currentUser");
            showLogin();
            return;
        }

        if (data.session && data.session.user) {
            syncLocalProfileFromAuth(data.session.user);
            await openDashboard();
        } else {
            localStorage.removeItem("currentUser");
            showLogin();
        }
    } catch (error) {
        console.error("Website initialization error:", error);
        localStorage.removeItem("currentUser");
        showLogin();
    }
}

initializeWebsite();
