// Owns browser persistence and learning-progress calculations for the dashboard.
window.SkillSpringProgress = (() => {
  const storageKey = "skillspring.learning.records";
  const weeklyLessonGoal = 5;
  const pathBySkill = {
    "Data analytics": [
      "Read a product analytics dashboard",
      "Choose metrics for a design change",
      "Present an evidence-based recommendation"
    ],
    "Design systems": [
      "Audit a component library",
      "Build a reusable interface pattern",
      "Document a design-system contribution"
    ],
    "Product strategy": [
      "Map a product opportunity",
      "Prioritize a roadmap decision",
      "Present a product strategy"
    ],
    "User research": [
      "Plan a focused user interview",
      "Synthesize research findings",
      "Share a research-backed recommendation"
    ],
    Prototyping: [
      "Choose a prototype fidelity",
      "Build an interactive user flow",
      "Test and refine a prototype"
    ],
    "UI design": [
      "Create a visual hierarchy",
      "Design a responsive screen",
      "Review an interface for accessibility"
    ]
  };

  function isDateString(value) {
    return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
  }

  function readRecords() {
    const savedRecords = localStorage.getItem(storageKey);
    if (!savedRecords) return [];
    const records = JSON.parse(savedRecords);
    if (!Array.isArray(records) || records.some((record) =>
      !record || typeof record.email !== "string" ||
      !Array.isArray(record.assessments) || !Array.isArray(record.courses) ||
      !Array.isArray(record.activityDates) ||
      record.activityDates.some((date) => !isDateString(date)) ||
      record.assessments.some((assessment) =>
        !assessment || !Object.prototype.hasOwnProperty.call(pathBySkill, assessment.skill) ||
        !Number.isInteger(assessment.confidence) || assessment.confidence < 1 || assessment.confidence > 5
      ) ||
      record.courses.some((course) =>
        !course || typeof course.id !== "string" || typeof course.title !== "string" ||
        !Number.isInteger(course.lessonCount) || course.lessonCount < 1 ||
        !Number.isInteger(course.completedLessons) || course.completedLessons < 0 ||
        course.completedLessons > course.lessonCount ||
        (course.completions !== undefined &&
          (!Array.isArray(course.completions) || course.completions.some((date) => !isDateString(date))))
      )
    )) {
      throw new Error("Saved learning progress is invalid.");
    }
    records.forEach((record) => {
      record.courses.forEach((course) => {
        if (!Array.isArray(course.completions)) course.completions = [];
      });
    });
    return records;
  }

  function writeRecord(records, record) {
    const recordIndex = records.findIndex((item) => item.email === record.email);
    if (recordIndex === -1) records.push(record);
    else records[recordIndex] = record;
    localStorage.setItem(storageKey, JSON.stringify(records));
  }

  function createCourseRecords(skill) {
    return pathBySkill[skill].map((title, index) => ({
      id: `${skill.toLowerCase().replace(/\s+/g, "-")}-${index + 1}`,
      title,
      completedLessons: 0,
      lessonCount: 3,
      completions: []
    }));
  }

  function getLocalDate(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function getWeekStart(date = new Date()) {
    const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const daysSinceMonday = (start.getDay() + 6) % 7;
    start.setDate(start.getDate() - daysSinceMonday);
    return getLocalDate(start);
  }

  function getStreak(activityDates) {
    const dates = new Set(activityDates);
    const today = new Date();
    let cursor = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    if (!dates.has(getLocalDate(cursor))) cursor.setDate(cursor.getDate() - 1);
    let streak = 0;
    while (dates.has(getLocalDate(cursor))) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    }
    return streak;
  }

  function loadUserProgress(email) {
    return readRecords().find((record) => record.email === email) || null;
  }

  function saveAssessment(email, skill, confidence) {
    if (!Object.prototype.hasOwnProperty.call(pathBySkill, skill) ||
      !Number.isInteger(confidence) || confidence < 1 || confidence > 5
    ) {
      throw new Error("The skill check-in values are invalid.");
    }
    const records = readRecords();
    const record = records.find((item) => item.email === email) || {
      email,
      assessments: [],
      courses: [],
      activityDates: []
    };
    record.assessments.push({ skill, confidence, createdAt: new Date().toISOString() });
    const skillPrefix = `${skill.toLowerCase().replace(/\s+/g, "-")}-`;
    if (!record.courses.some((course) => course.id.startsWith(skillPrefix))) {
      record.courses.push(...createCourseRecords(skill));
    }
    writeRecord(records, record);
    return record;
  }

  function completeLesson(email, courseId) {
    const records = readRecords();
    const record = records.find((item) => item.email === email);
    if (!record) throw new Error("No saved learning path was found.");
    const course = record.courses.find((item) => item.id === courseId);
    if (!course) throw new Error("The selected learning path was not found.");
    if (course.completedLessons >= course.lessonCount) {
      throw new Error("All lessons in this learning path are already complete.");
    }
    const date = getLocalDate();
    course.completedLessons += 1;
    course.completions.push(date);
    record.activityDates.push(date);
    writeRecord(records, record);
    return record;
  }

  function summarizeProgress(record) {
    if (!record) {
      return { latestAssessment: null, skills: 0, lessons: 0, streak: 0, weeklyLessons: 0 };
    }
    const weekStart = getWeekStart();
    return {
      latestAssessment: record.assessments[record.assessments.length - 1] || null,
      skills: new Set(record.assessments.map((assessment) => assessment.skill)).size,
      lessons: record.courses.reduce((total, course) => total + course.completedLessons, 0),
      streak: getStreak(record.activityDates),
      weeklyLessons: record.courses.reduce((total, course) =>
        total + course.completions.filter((date) => date >= weekStart).length, 0
      )
    };
  }

  function confidenceToPercent(confidence) {
    return Math.max(0, Math.min(100, confidence * 20));
  }

  return Object.freeze({
    weeklyLessonGoal,
    loadUserProgress,
    saveAssessment,
    completeLesson,
    summarizeProgress,
    confidenceToPercent
  });
})();
