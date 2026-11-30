const assessmentModal = document.querySelector("#assessmentModal");
const assessmentButton = document.querySelector("#assessmentButton");
const closeModalButton = document.querySelector("#closeModal");
const assessmentForm = document.querySelector("#assessmentForm");
const confidenceInput = document.querySelector("#confidence");
const confidenceOutput = document.querySelector("#confidenceOutput");
const toast = document.querySelector("#toast");
const sidebar = document.querySelector("#sidebar");
const menuButton = document.querySelector("#menuButton");
const careerRoleSelect = document.querySelector("#careerRole");
const careerSkillInputs = document.querySelector("#careerSkillInputs");
const careerAnalysisForm = document.querySelector("#careerAnalysisForm");
const careerAnalysisSubmit = document.querySelector("#careerAnalysisSubmit");
const careerAnalysisMessage = document.querySelector("#careerAnalysisMessage");
const careerAnalysisResults = document.querySelector("#careerAnalysisResults");
const careerResources = document.querySelector("#careerResources");
const careerRoadmapTimeline = document.querySelector("#careerRoadmapTimeline");
const apiBase = window.location.port && window.location.port !== "5000"
  ? "http://127.0.0.1:5000/api"
  : "/api";
const sessionKey = "skillspring.session";
const {
  weeklyLessonGoal,
  loadUserProgress,
  saveAssessment,
  completeLesson,
  summarizeProgress,
  confidenceToPercent
} = window.SkillSpringProgress;
let toastTimer;
let session;
let learningRecord;
let careerRoleRequest = 0;

async function requestCareerApi(path, options) {
  let response;
  try {
    response = await fetch(`${apiBase}${path}`, options);
  } catch {
    throw new Error("Could not reach the Flask API. Start the backend with `python app.py`.");
  }
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error("The Flask API returned an invalid response.");
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("The Flask API response must be a JSON object.");
  }
  if (!response.ok) {
    throw new Error(payload.error || `The Flask API request failed (${response.status}).`);
  }
  return payload;
}

function setCareerAnalysisMessage(message, isError = false) {
  careerAnalysisMessage.textContent = message;
  careerAnalysisMessage.classList.toggle("career-analysis-error", isError);
}

function renderCareerSkillInputs(skills) {
  careerSkillInputs.replaceChildren(...skills.map((skill, index) => {
    const row = document.createElement("label");
    row.className = "career-skill-input";
    row.htmlFor = `careerSkillLevel${index}`;
    const name = document.createElement("span");
    name.className = "career-skill-name";
    name.textContent = skill.skill;
    const requirement = document.createElement("small");
    requirement.textContent = `${skill.required_level} required`;
    const details = document.createElement("span");
    details.className = "career-skill-details";
    details.append(name, requirement);
    const level = document.createElement("select");
    level.className = "career-skill-level";
    level.id = `careerSkillLevel${index}`;
    level.dataset.skill = skill.skill;
    const notAssessed = document.createElement("option");
    notAssessed.value = "";
    notAssessed.textContent = "Not assessed";
    level.append(notAssessed);
    [1, 2, 3, 4, 5].forEach((score) => {
      const option = document.createElement("option");
      option.value = String(score);
      option.textContent = `${score} — ${["", "Novice", "Beginner", "Intermediate", "Advanced", "Expert"][score]}`;
      level.append(option);
    });
    row.append(details, level);
    return row;
  }));
}

async function loadCareerSkills() {
  const requestId = ++careerRoleRequest;
  const role = careerRoleSelect.value;
  careerAnalysisResults.hidden = true;
  careerAnalysisSubmit.disabled = true;
  careerSkillInputs.replaceChildren();
  if (!role) return;

  setCareerAnalysisMessage("Loading role requirements…");
  try {
    const result = await requestCareerApi(`/roles/${encodeURIComponent(role)}/skills`);
    if (requestId !== careerRoleRequest) return;
    if (!Array.isArray(result?.skills)) {
      throw new Error("The Flask API did not return a skills list. Restart the backend with `python app.py`.");
    }
    renderCareerSkillInputs(result.skills);
    careerAnalysisSubmit.disabled = false;
    setCareerAnalysisMessage(
      `${result.skills.length} required skills for ${result.career_role}. Leave a skill as Not assessed if you have not assessed it yet.`
    );
  } catch (error) {
    if (requestId !== careerRoleRequest) return;
    setCareerAnalysisMessage(error.message, true);
    careerSkillInputs.replaceChildren();
  }
}

async function initializeCareerAnalysis() {
  try {
    const result = await requestCareerApi("/roles");
    if (!Array.isArray(result.roles)) {
      throw new Error("The Flask API did not return a career roles list.");
    }
    careerRoleSelect.replaceChildren();
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Select a career role";
    careerRoleSelect.append(placeholder);
    result.roles.forEach((role) => {
      const option = document.createElement("option");
      option.value = role.career_role;
      option.textContent = `${role.career_role} — ${role.role_family}`;
      careerRoleSelect.append(option);
    });
    careerRoleSelect.disabled = false;
    setCareerAnalysisMessage("Select a career role to load its required skills.");
  } catch (error) {
    careerRoleSelect.replaceChildren();
    const option = document.createElement("option");
    option.value = "";
    option.textContent = "Career roles could not be loaded";
    careerRoleSelect.append(option);
    setCareerAnalysisMessage(error.message, true);
  }
}

function renderCareerAnalysis(result) {
  if (!result || !Array.isArray(result.skills) || !Number.isFinite(result.match_percent) ||
    !result.summary || typeof result.summary !== "object" ||
    !["required_skills", "missing_skills", "weak_skills", "skills_meeting_requirement"]
      .every((key) => Number.isFinite(result.summary[key]))
  ) {
    throw new Error("The Flask API returned an incomplete skill analysis. Restart the backend with `python app.py`.");
  }

  document.querySelector("#careerMatchPercent").textContent = `${result.match_percent}%`;
  const summary = result.summary;
  document.querySelector("#careerSummaryText").textContent =
    `${summary.skills_meeting_requirement} of ${summary.required_skills} skills meet the requirement; ` +
    `${summary.weak_skills} are weak and ${summary.missing_skills} are missing.`;
  const resultsBody = document.querySelector("#careerResultsBody");
  resultsBody.replaceChildren(...result.skills.map((skill) => {
    const row = document.createElement("tr");
    const values = [
      skill.skill,
      skill.your_level,
      skill.required_level,
      `${skill.importance}/5`
    ];
    values.forEach((value) => {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.append(cell);
    });
    const statusCell = document.createElement("td");
    const status = document.createElement("span");
    status.className = `career-gap-status ${skill.status.toLowerCase().replace(/\s+/g, "-")}`;
    status.textContent = skill.status;
    statusCell.append(status);
    row.append(statusCell);
    return row;
  }));
  const recommendationsAvailable = renderCareerResources(result.recommended_resources);
  renderCareerRoadmap(result.learning_roadmap);
  careerAnalysisResults.hidden = false;
  return recommendationsAvailable;
}

function renderCareerResources(resources) {
  if (!Array.isArray(resources)) {
    const warning = document.createElement("p");
    warning.className = "empty-state";
    warning.textContent =
      "The Flask API response is missing recommendations. Stop the server, open this SkillSpring project folder, and run `python app.py`.";
    careerResources.replaceChildren(warning);
    return false;
  }

  if (resources.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty-state";
    empty.textContent = "No matching resources were found for these skill gaps.";
    careerResources.replaceChildren(empty);
    return true;
  }

  careerResources.replaceChildren(...resources.map((resource) => {
    const card = document.createElement("article");
    card.className = "career-resource-card";
    const top = document.createElement("div");
    top.className = "career-resource-top";
    const title = document.createElement("h4");
    title.textContent = resource.title;
    const difficulty = document.createElement("span");
    difficulty.className = "career-resource-difficulty";
    difficulty.textContent = resource.difficulty;
    top.append(title, difficulty);
    const description = document.createElement("p");
    description.textContent = resource.description;
    const matches = document.createElement("p");
    matches.className = "career-resource-matches";
    matches.textContent = `Matched skills: ${resource.matched_skills.join(", ")}`;
    const link = document.createElement("a");
    link.href = resource.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Open resource";
    card.append(top, description, matches, link);
    return card;
  }));
  return true;
}

function renderCareerRoadmap(roadmap) {
  careerRoadmapTimeline.replaceChildren();
  if (!roadmap || !Array.isArray(roadmap.stages)) {
    const message = document.createElement("p");
    message.className = "empty-state";
    message.textContent = "The learning roadmap could not be loaded. Restart Flask from this project folder.";
    careerRoadmapTimeline.append(message);
    return;
  }
  if (!roadmap.has_gaps) {
    const message = document.createElement("p");
    message.className = "empty-state";
    message.textContent = "No missing or weak career skills were found. You are ready to take on a practical project.";
    careerRoadmapTimeline.append(message);
    return;
  }

  const timeline = document.createElement("ol");
  timeline.className = "roadmap-timeline";
  roadmap.stages.forEach((stage, index) => {
    const stageItem = document.createElement("li");
    stageItem.className = "roadmap-stage";
    const marker = document.createElement("span");
    marker.className = "roadmap-stage-marker";
    marker.textContent = String(index + 1);
    marker.setAttribute("aria-hidden", "true");
    const content = document.createElement("div");
    content.className = "roadmap-stage-content";
    const heading = document.createElement("div");
    heading.className = "roadmap-stage-heading";
    const title = document.createElement("h4");
    title.textContent = stage.title;
    const description = document.createElement("p");
    description.textContent = stage.description;
    heading.append(title, description);
    content.append(heading);

    if (stage.project) {
      const projectCard = document.createElement("article");
      projectCard.className = "roadmap-project-card";
      const projectTitle = document.createElement("h5");
      projectTitle.textContent = stage.project.title;
      const projectDescription = document.createElement("p");
      projectDescription.textContent = stage.project.description;
      projectCard.append(projectTitle, projectDescription);
      if (Array.isArray(stage.project.skills) && stage.project.skills.length) {
        const skillList = document.createElement("ul");
        skillList.className = "roadmap-project-skills";
        stage.project.skills.forEach((skill) => {
          const item = document.createElement("li");
          item.textContent = skill;
          skillList.append(item);
        });
        projectCard.append(skillList);
      }
      appendRoadmapResources(projectCard, stage.project.resources);
      content.append(projectCard);
    } else if (Array.isArray(stage.skills) && stage.skills.length) {
      const skillGrid = document.createElement("div");
      skillGrid.className = "roadmap-skill-grid";
      stage.skills.forEach((skill) => {
        const card = document.createElement("article");
        card.className = "roadmap-skill-card";
        const cardHeading = document.createElement("div");
        cardHeading.className = "roadmap-skill-heading";
        const skillName = document.createElement("h5");
        skillName.textContent = skill.skill;
        const level = document.createElement("span");
        level.className = "roadmap-level";
        level.textContent = `Target: ${skill.level}`;
        cardHeading.append(skillName, level);
        const currentLevel = document.createElement("p");
        currentLevel.className = "roadmap-current-level";
        currentLevel.textContent = `${skill.status} · Current level: ${skill.current_level}`;
        card.append(cardHeading, currentLevel);

        if (Array.isArray(skill.prerequisites) && skill.prerequisites.length) {
          const prerequisites = document.createElement("p");
          prerequisites.className = "roadmap-prerequisites";
          const prerequisiteGaps = Array.isArray(skill.prerequisite_gaps)
            ? skill.prerequisite_gaps
            : [];
          prerequisites.textContent = prerequisiteGaps.length
            ? `Learn after: ${prerequisiteGaps.join(", ")}`
            : `Prerequisites already covered: ${skill.prerequisites.join(", ")}`;
          card.append(prerequisites);
        }
        appendRoadmapResources(card, skill.resources);
        skillGrid.append(card);
      });
      content.append(skillGrid);
    } else {
      const empty = document.createElement("p");
      empty.className = "roadmap-empty-stage";
      empty.textContent = "No current gaps at this stage.";
      content.append(empty);
    }

    stageItem.append(marker, content);
    timeline.append(stageItem);
  });
  careerRoadmapTimeline.append(timeline);
}

function appendRoadmapResources(container, resources) {
  const list = document.createElement("div");
  list.className = "roadmap-resource-list";
  if (!Array.isArray(resources) || resources.length === 0) {
    const empty = document.createElement("p");
    empty.className = "roadmap-resource-empty";
    empty.textContent = "No matching resource is currently tagged for this skill.";
    list.append(empty);
    container.append(list);
    return;
  }

  resources.forEach((resource) => {
    const link = document.createElement("a");
    link.className = "roadmap-resource";
    link.href = resource.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    const title = document.createElement("strong");
    title.textContent = resource.title;
    const difficulty = document.createElement("span");
    difficulty.textContent = resource.difficulty;
    const description = document.createElement("small");
    description.textContent = resource.description;
    link.append(title, difficulty, description);
    list.append(link);
  });
  container.append(list);
}

function leaveDashboard() {
  sessionStorage.removeItem(sessionKey);
  window.location.replace("auth.html");
}

try {
  session = JSON.parse(sessionStorage.getItem(sessionKey) || "null");
  if (!session?.name || !session?.email) {
    leaveDashboard();
  }
} catch {
  leaveDashboard();
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("visible"), 3200);
}

function createEmptyState(container, message) {
  const empty = document.createElement("p");
  empty.className = "empty-state";
  empty.textContent = message;
  container.replaceChildren(empty);
}

function renderSkillRecords(record) {
  const skillRecords = document.querySelector("#skillRecords");
  const latestBySkill = new Map();
  record.assessments.forEach((assessment) => latestBySkill.set(assessment.skill, assessment));
  const latest = Array.from(latestBySkill.values());
  if (!latest.length) {
    createEmptyState(skillRecords, "Complete a skill check-in to see your saved levels here.");
    return;
  }

  skillRecords.replaceChildren(...latest.map((assessment) => {
    const row = document.createElement("div");
    row.className = "skill-record";
    const label = document.createElement("span");
    label.textContent = assessment.skill;
    const track = document.createElement("div");
    track.className = "progress-track";
    const bar = document.createElement("i");
    const level = confidenceToPercent(assessment.confidence);
    bar.style.width = `${level}%`;
    track.append(bar);
    const score = document.createElement("strong");
    score.textContent = `${assessment.confidence}/5`;
    row.append(label, track, score);
    return row;
  }));
}

function renderCourses(record) {
  const courseList = document.querySelector("#courseList");
  if (!record || record.courses.length === 0) {
    createEmptyState(courseList, "Your learning path will appear here after your first skill check-in.");
    return;
  }

  courseList.replaceChildren(...record.courses.map((course, index) => {
    const percent = Math.round((course.completedLessons / course.lessonCount) * 100);
    const item = document.createElement("article");
    item.className = "course-item";
    const thumb = document.createElement("div");
    thumb.className = `course-thumb ${["thumb-purple", "thumb-green", "thumb-yellow"][index % 3]}`;
    thumb.setAttribute("aria-hidden", "true");
    thumb.textContent = ["◉", "⌁", "✳"][index % 3];
    const info = document.createElement("div");
    info.className = "course-info";
    const meta = document.createElement("div");
    meta.className = "course-meta";
    const kind = document.createElement("span");
    kind.textContent = "LEARNING PATH";
    const tag = document.createElement("span");
    tag.className = "course-tag tag-soft";
    tag.textContent = course.completedLessons === course.lessonCount ? "COMPLETED" : "IN PROGRESS";
    meta.append(kind, tag);
    const title = document.createElement("h3");
    title.textContent = course.title;
    const progress = document.createElement("div");
    progress.className = "course-progress";
    const track = document.createElement("div");
    track.className = "progress-track";
    const bar = document.createElement("i");
    bar.style.width = `${percent}%`;
    track.append(bar);
    const score = document.createElement("span");
    score.textContent = `${percent}%`;
    progress.append(track, score);
    info.append(meta, title, progress);
    const action = document.createElement("button");
    action.className = "course-action";
    action.type = "button";
    action.dataset.courseId = course.id;
    action.disabled = course.completedLessons >= course.lessonCount;
    action.setAttribute("aria-label", course.completedLessons >= course.lessonCount
      ? `${course.title} completed`
      : `Mark the next lesson complete in ${course.title}`);
    action.textContent = course.completedLessons >= course.lessonCount ? "Done" : "Complete";
    item.append(thumb, info, action);
    return item;
  }));
}

function renderAchievements(record) {
  const achievementList = document.querySelector("#achievementList");
  const completedCourses = record ? record.courses.filter((course) =>
    course.completedLessons === course.lessonCount
  ) : [];
  if (!completedCourses.length) {
    createEmptyState(achievementList, "Completed learning paths will show up here.");
    return;
  }
  achievementList.replaceChildren(...completedCourses.map((course) => {
    const item = document.createElement("div");
    item.className = "achievement";
    const icon = document.createElement("span");
    icon.className = "achievement-icon badge-blue";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = "✧";
    const text = document.createElement("span");
    const title = document.createElement("strong");
    title.textContent = "Learning path complete";
    const details = document.createElement("small");
    details.textContent = course.title;
    text.append(title, details);
    const date = document.createElement("span");
    date.className = "achievement-date";
    date.textContent = "DONE";
    item.append(icon, text, date);
    return item;
  }));
}

function renderDashboard() {
  const progress = summarizeProgress(learningRecord);
  const nameParts = session.name.trim().split(/\s+/);
  const firstName = nameParts[0] || "there";
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  document.querySelector("#welcomeTitle").firstChild.textContent = `${greeting}, ${firstName} `;
  document.querySelector("#todayLabel").textContent = new Intl.DateTimeFormat(undefined, {
    weekday: "long", month: "long", day: "numeric"
  }).format(new Date());
  document.querySelector(".profile-text strong").textContent = session.name;
  document.querySelector(".profile-text small").textContent = session.email;
  document.querySelector(".avatar").textContent = nameParts.slice(0, 2)
    .map((part) => part[0].toUpperCase()).join("");

  const firstTime = !learningRecord || learningRecord.assessments.length === 0;
  const subtitle = document.querySelector("#welcomeSubtitle");
  const assessmentLabel = document.querySelector("#assessmentButtonLabel");
  const coachButton = document.querySelector("#coachButton");
  const latestAssessment = progress.latestAssessment;
  if (firstTime) {
    subtitle.textContent = "You’re at the start of your learning journey. Check in on a skill to create your first learning path.";
    assessmentLabel.textContent = "Start your assessment";
    document.querySelector("#modalTitle").textContent = "Start your skill check-in";
    document.querySelector("#skillsDescription").textContent = "Your saved check-ins will appear here.";
    document.querySelector("#insightText").textContent = "Start a skill check-in to get a personalized learning path.";
    document.querySelector("#coachTitle").textContent = "Start with a skill check-in.";
    document.querySelector("#coachCopy").textContent = "Tell us what you want to learn and we’ll create your first path.";
    document.querySelector("#coachEyebrow").textContent = "YOUR NEXT STEP";
    coachButton.innerHTML = 'Start your assessment <span aria-hidden="true">→</span>';
    document.querySelector("#pathProgress").hidden = true;
  } else {
    subtitle.textContent = `Your latest check-in is for ${latestAssessment.skill}. Keep building at your own pace.`;
    assessmentLabel.textContent = "Update assessment";
    document.querySelector("#modalTitle").textContent = "Update your skill check-in";
    document.querySelector("#skillsDescription").textContent = "Your levels are based on your saved confidence check-ins.";
    document.querySelector("#insightText").textContent =
      `Your current focus is ${latestAssessment.skill}. Complete lessons in your learning path to track progress.`;
    document.querySelector("#coachTitle").textContent = "Every completed lesson counts.";
    document.querySelector("#coachCopy").textContent =
      "Pick a lesson from your learning path and mark it complete when you finish.";
    document.querySelector("#coachEyebrow").textContent = "YOUR LEARNING MOMENTUM";
    coachButton.innerHTML = 'Go to your path <span aria-hidden="true">→</span>';
    document.querySelector("#pathProgress").hidden = false;
  }

  const lessons = progress.lessons;
  const skills = progress.skills;
  const streak = progress.streak;
  document.querySelector("#readinessValue").innerHTML = latestAssessment
    ? `${latestAssessment.confidence}<span>/5</span>`
    : "—";
  document.querySelector("#skillsValue").innerHTML = `${skills}<span class="stat-word"> skills</span>`;
  document.querySelector("#lessonsValue").innerHTML = `${lessons}<span class="stat-word"> lessons</span>`;
  document.querySelector("#streakValue").innerHTML = `${streak}<span class="stat-word"> days</span>`;
  document.querySelector("#sidebarStreak").textContent = `${streak} day${streak === 1 ? "" : "s"} streak`;
  document.querySelector("#navSkillCount").textContent = String(skills);

  if (learningRecord) {
    renderSkillRecords(learningRecord);
    renderCourses(learningRecord);
    renderAchievements(learningRecord);
    document.querySelector("#weeklyGoalText").textContent = `${progress.weeklyLessons} of ${weeklyLessonGoal} lessons`;
    document.querySelector("#weeklyGoalProgress").style.width =
      `${Math.min(100, (progress.weeklyLessons / weeklyLessonGoal) * 100)}%`;
  } else {
    renderSkillRecords({ assessments: [] });
    renderCourses(null);
    renderAchievements(null);
    document.querySelector("#weeklyGoalText").textContent = `0 of ${weeklyLessonGoal} lessons`;
    document.querySelector("#weeklyGoalProgress").style.width = "0%";
  }
}

function openAssessment() {
  assessmentModal.hidden = false;
  document.body.classList.add("modal-open");
  document.querySelector("#focusSkill").focus();
}

function closeAssessment() {
  assessmentModal.hidden = true;
  document.body.classList.remove("modal-open");
  assessmentButton.focus();
}

assessmentButton.addEventListener("click", openAssessment);
closeModalButton.addEventListener("click", closeAssessment);
assessmentModal.addEventListener("click", (event) => {
  if (event.target === assessmentModal) closeAssessment();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !assessmentModal.hidden) closeAssessment();
});

confidenceInput.addEventListener("input", () => {
  confidenceOutput.value = `${confidenceInput.value} / 5`;
});

careerRoleSelect.addEventListener("change", loadCareerSkills);
careerAnalysisForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const requestId = careerRoleRequest;
  const careerRole = careerRoleSelect.value;
  careerAnalysisSubmit.disabled = true;
  setCareerAnalysisMessage("Analyzing your skill gaps…");
  const skills = Array.from(careerSkillInputs.querySelectorAll(".career-skill-level"), (input) => ({
    skill: input.dataset.skill,
    level: input.value ? Number(input.value) : null
  }));
  try {
    const result = await requestCareerApi("/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ career_role: careerRole, skills })
    });
    if (requestId !== careerRoleRequest || careerRole !== careerRoleSelect.value) return;
    const recommendationsAvailable = renderCareerAnalysis(result);
    setCareerAnalysisMessage(recommendationsAvailable
      ? `Analysis complete for ${result.career_role}.`
      : `Skill analysis complete for ${result.career_role}; restart Flask from this project folder to load recommendations.`);
  } catch (error) {
    if (requestId !== careerRoleRequest || careerRole !== careerRoleSelect.value) return;
    careerAnalysisResults.hidden = true;
    setCareerAnalysisMessage(error.message, true);
  } finally {
    if (requestId === careerRoleRequest) careerAnalysisSubmit.disabled = false;
  }
});

assessmentForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const skill = document.querySelector("#focusSkill").value;
  const confidence = Number(confidenceInput.value);
  try {
    learningRecord = saveAssessment(session.email, skill, confidence);
  } catch (error) {
    showToast(`Could not save your learning progress: ${error.message}`);
    return;
  }
  renderDashboard();
  closeAssessment();
  showToast(`Your check-in for ${skill} has been saved.`);
});

menuButton.addEventListener("click", () => {
  const isOpen = sidebar.classList.toggle("open");
  menuButton.setAttribute("aria-expanded", String(isOpen));
  menuButton.setAttribute("aria-label", isOpen ? "Close navigation" : "Open navigation");
});

document.querySelectorAll(".nav-link").forEach((link) => {
  link.addEventListener("click", () => {
    document.querySelectorAll(".nav-link").forEach((item) => item.classList.remove("active"));
    link.classList.add("active");
    sidebar.classList.remove("open");
    menuButton.setAttribute("aria-expanded", "false");
    menuButton.setAttribute("aria-label", "Open navigation");
  });
});

document.querySelectorAll("[data-scroll]").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelector(button.dataset.scroll)?.scrollIntoView({ behavior: "smooth", block: "start" });
  });
});

document.querySelector("#courseList").addEventListener("click", (event) => {
  const button = event.target.closest(".course-action");
  if (!button || button.disabled) return;
  try {
    learningRecord = completeLesson(session.email, button.dataset.courseId);
  } catch (error) {
    showToast(`Could not save your learning progress: ${error.message}`);
    return;
  }
  renderDashboard();
  const course = learningRecord.courses.find((item) => item.id === button.dataset.courseId);
  showToast(`Lesson completed in ${course.title}. Your progress has been saved.`);
});

document.querySelector("#viewSkillsButton").addEventListener("click", () => {
  showToast(learningRecord?.assessments.length
    ? "Your skill levels reflect your saved check-ins."
    : "Complete a skill check-in to start tracking your skills.");
});

document.querySelector(".notification-button").addEventListener("click", () => {
  showToast("Your learning progress is up to date.");
});

document.querySelector(".profile-button").addEventListener("click", leaveDashboard);
document.querySelector("#accountButton").addEventListener("click", leaveDashboard);
document.querySelector(".more-button").addEventListener("click", () => {
  showToast(learningRecord?.courses.length
    ? "Your path is based on your latest skill check-in."
    : "Complete a skill check-in to build your learning path.");
});
document.querySelector("#coachButton").addEventListener("click", () => {
  if (!learningRecord?.assessments.length) openAssessment();
  else document.querySelector("#learning").scrollIntoView({ behavior: "smooth", block: "start" });
});

if (session?.name && session?.email) {
  initializeCareerAnalysis();
  try {
    learningRecord = loadUserProgress(session.email);
    renderDashboard();
  } catch (error) {
    showToast(`Could not load your learning progress: ${error.message}`);
    const firstName = session.name.trim().split(/\s+/)[0] || "there";
    document.querySelector("#welcomeTitle").firstChild.textContent = `Welcome, ${firstName} `;
    document.querySelector("#welcomeSubtitle").textContent =
      "Your saved learning progress could not be loaded. Reload the page or check this browser’s stored data.";
    document.querySelector(".profile-text strong").textContent = session.name;
    document.querySelector(".profile-text small").textContent = session.email;
    document.querySelector(".stats-grid").hidden = true;
    document.querySelector(".content-grid").hidden = true;
    document.querySelector(".bottom-grid").hidden = true;
    assessmentButton.disabled = true;
    document.querySelector("#coachButton").disabled = true;
  }
} else {
  leaveDashboard();
}
