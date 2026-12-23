const CourseModel = require("../models/CoursesModel");
const CourseSectionModel = require("../models/CourseSectionModel");
const EnrollmentModel = require("../models/EnrollmentModel");
const EventModel = require("../models/EventsModel");
const NewsletterModel = require("../models/NewsletterSubscriptionModel");
const UserModel = require("../models/UserModel");
const { computeStreak } = require("./StreakService");
const AppError = require("../utils/AppError");

/**
 * Browser tools that ship with the product. The ids match the frontend
 * registry (features/tools/toolRegistry.js) so `/tools/:id` always resolves.
 */
const TOOLS = [
  {
    id: "json-formatter",
    name: "JSON Formatter",
    description: "Format, validate and inspect JSON data.",
    category: "Developer Tools",
    url: "/tools/json-formatter",
    usefulFor: ["REST APIs", "JSON", "API Responses"],
  },
  {
    id: "jwt-decoder",
    name: "JWT Decoder",
    description: "Decode a JWT header and payload locally in the browser.",
    category: "Authentication & Security",
    url: "/tools/jwt-decoder",
    usefulFor: ["JWT", "Authentication", "Authorization"],
  },
  {
    id: "base64",
    name: "Base64 Encoder / Decoder",
    description: "Encode and decode Base64 text without leaving the tab.",
    category: "Authentication & Security",
    url: "/tools/base64",
    usefulFor: ["Base64", "Data Encoding", "Web Development"],
  },
  {
    id: "url-encoder",
    name: "URL Encoder / Decoder",
    description: "Encode and decode URL components safely.",
    category: "Developer Tools",
    url: "/tools/url-encoder",
    usefulFor: ["URLs", "Query Parameters", "APIs"],
  },
  {
    id: "uuid-generator",
    name: "UUID Generator",
    description: "Generate unique UUIDs for development and testing.",
    category: "Developer Tools",
    url: "/tools/uuid-generator",
    usefulFor: ["UUID", "Databases", "Backend Development"],
  },
  {
    id: "regex-tester",
    name: "Regex Tester",
    description: "Test regular expressions against text with instant feedback.",
    category: "Programming & Validation",
    url: "/tools/regex-tester",
    usefulFor: ["Regular Expressions", "Validation", "JavaScript"],
  },
  {
    id: "markdown-preview",
    name: "Markdown Previewer",
    description: "Write Markdown and preview the rendered result.",
    category: "Documentation",
    url: "/tools/markdown-preview",
    usefulFor: ["Markdown", "README Files", "Documentation"],
  },
];

const getPlatformStats = async () => {
  const [coursesCount, learnersCount, eventsCount] = await Promise.all([
    CourseModel.countDocuments({ status: "published" }),
    UserModel.countDocuments({ isActive: { $ne: false } }),
    EventModel.countDocuments({ status: "published", date: { $gte: new Date() } }),
  ]);

  return {
    coursesCount,
    learnersCount,
    toolsCount: TOOLS.length,
    eventsCount,
    // Aliases for views that read the shorter names.
    courses: coursesCount,
    learners: learnersCount,
    tools: TOOLS.length,
    events: eventsCount,
    updatedAt: new Date().toISOString(),
  };
};

const getTools = async (category) => {
  if (!category) return TOOLS;

  const needle = String(category).trim().toLowerCase();
  return TOOLS.filter((tool) => tool.category.toLowerCase() === needle);
};

const getToolById = async (toolId) => {
  const tool = TOOLS.find((entry) => entry.id === toolId);

  if (!tool) {
    throw new AppError("Tool not found", 404);
  }

  return tool;
};

const modulesFor = async (course, percentComplete, currentModuleIndex) => {
  if (Array.isArray(course.modules) && course.modules.length > 0) {
    return course.modules.map((module, index) => ({
      title: module.title,
      duration: module.duration ?? 0,
      completed: Boolean(module.completed) || index < currentModuleIndex,
    }));
  }

  const sections = await CourseSectionModel.find({ course: course._id })
    .select("title")
    .sort({ order: 1 })
    .lean();

  return sections.map((section, index) => ({
    title: section.title,
    duration: 0,
    completed: index < currentModuleIndex,
  }));
};

/**
 * Everything the landing/dashboard widgets need about the signed-in learner.
 * Falls back to the most recent active enrollment when the snapshot fields on
 * the user document are empty, so existing accounts render real data.
 */
const getLearnerSummary = async (userId) => {
  const user = await UserModel.findById(userId)
    .select("fullname streakDays activityDays activeCourseProgress sprintTasks")
    .lean();

  if (!user) {
    throw new AppError("User not found", 404);
  }

  let course = null;
  let percentComplete = Number(user.activeCourseProgress?.percentComplete) || 0;
  let currentModuleIndex =
    Number(user.activeCourseProgress?.currentModuleIndex) || 0;
  let timeRemaining = Number(user.activeCourseProgress?.timeRemaining) || 0;

  if (user.activeCourseProgress?.courseId) {
    course = await CourseModel.findById(user.activeCourseProgress.courseId)
      .populate("category", "name")
      .lean();
  }

  if (!course) {
    const enrollment = await EnrollmentModel.findOne({
      userId,
      status: "active",
    })
      .sort({ updatedAt: -1 })
      .populate({
        path: "courseId",
        populate: { path: "category", select: "name" },
      })
      .lean();

    if (enrollment && enrollment.courseId) {
      course = enrollment.courseId;
      percentComplete = Number(enrollment.progress) || 0;
      currentModuleIndex = Math.max(
        Math.round(((Number(enrollment.progress) || 0) / 100) * 4),
        0,
      );
    }
  }

  let activeCourseProgress = null;

  if (course) {
    const clamped = Math.min(100, Math.max(0, Math.round(percentComplete)));

    if (!timeRemaining) {
      timeRemaining = Math.max(
        0,
        Math.round((Number(course.duration) || 0) * (1 - clamped / 100)),
      );
    }

    activeCourseProgress = {
      courseId: course._id,
      courseTitle: course.title,
      slug: course.slug || null,
      categoryName: course.category?.name || null,
      level: course.level || null,
      imageUrl: course.thumbnail || course.imageUrl || null,
      percentComplete: clamped,
      currentModuleIndex,
      timeRemaining,
      modules: await modulesFor(course, clamped, currentModuleIndex),
    };
  }

  const activityDays = (user.activityDays || [])
    .map((moment) => new Date(moment))
    .filter((moment) => !Number.isNaN(moment.getTime()))
    .map((moment) => moment.toISOString());

  return {
    // Tracked sign-ins and lessons win over the older stored snapshot.
    streakDays: activityDays.length
      ? computeStreak(activityDays)
      : Number(user.streakDays) || 0,
    activityDays,
    sprintTasks: (user.sprintTasks || []).map((task) => ({
      text: task.text,
      completed: Boolean(task.completed),
    })),
    activeCourseProgress,
  };
};

const toggleSprintTask = async (userId, index) => {
  const user = await UserModel.findById(userId);

  if (!user) {
    throw new AppError("User not found", 404);
  }

  const task = user.sprintTasks[index];

  if (!task) {
    throw new AppError("Sprint task not found", 404);
  }

  task.completed = !task.completed;
  await user.save();

  return {
    sprintTasks: user.sprintTasks.map((entry) => ({
      text: entry.text,
      completed: Boolean(entry.completed),
    })),
  };
};

const subscribeToNewsletter = async (email, source = "footer") => {
  const normalized = String(email).trim().toLowerCase();

  await NewsletterModel.findOneAndUpdate(
    { email: normalized },
    {
      $set: { source: source || "footer" },
      $setOnInsert: { email: normalized, subscribedAt: new Date() },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );

  return { email: normalized, subscribed: true };
};

module.exports = {
  getPlatformStats,
  getTools,
  getToolById,
  getLearnerSummary,
  toggleSprintTask,
  subscribeToNewsletter,
};
