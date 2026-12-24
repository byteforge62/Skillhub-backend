require("dotenv").config();
require("./events/listners");

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");
const path = require("path");

const userRoutes = require("./routes/UserRoutes");
const courseRoutes = require("./routes/CourseRoutes");
const courseSectionRoutes = require("./routes/courseSectionRoutes");
const lessonRoutes = require("./routes/lessonRoutes");
const achievementRoutes = require("./routes/AchievementRoutes");
const analyticsRoutes = require("./routes/AnalyticsRoutes");
const adminlogRoutes = require("./routes/AdminLogRoutes");
const blogsRoutes = require("./routes/BlogsRoutes");
const categoryRoutes = require("./routes/CategoriesRoutes");
const certificatesRoutes = require("./routes/CertificateRoutes");
const enrollmentRoutes = require("./routes/EnrollmentRoutes");
const eventRoutes = require("./routes/EventsRoutes");
const feedbackRoutes = require("./routes/FeedbackRoutes");
const messagesRoutes = require("./routes/MessagesRoutes");
const notificationRoutes = require("./routes/NotificationRoutes");
const reportRoutes = require("./routes/ReportRoutes");
const resourceRoutes = require("./routes/ResourceRoutes");
const overviewRoutes = require("./routes/OverviewRoutes");
const quizRoutes = require("./routes/QuizRoutes");
const progressRoutes = require("./routes/ProgressRoutes");
const postRoutes = require("./routes/PostRoutes");
const communityRoutes = require("./routes/CommunityRoutes");
const activityRoutes = require("./routes/ActivityRoutes");
const adminOverviewRoutes = require("./routes/AdminDashboardOverviewRoutes");
const userSettingsRoutes = require("./routes/UserSettingsRoutes")
const platformRoutes = require("./routes/PlatformRoutes")
const linkMetadataRoutes = require("./routes/LinkMetadataRoutes")
const lessonSourceRoutes = require("./routes/LessonSourceRoutes")
const linkHealthRoutes = require("./routes/LinkHealthRoutes")
const searchRoutes = require("./routes/SearchRoutes")
const aiRoutes = require("./routes/AiRoutes")
const studyRoomRoutes = require("./routes/StudyRoomRoutes")
const skillTreeRoutes = require("./routes/SkillTreeRoutes")
const roadmapRoutes = require("./routes/RoadmapRoutes")
const learningRoutes = require("./routes/learningRoutes")
const errorHandler = require("./middleware/errorHandler")
const { corsOrigin } = require("./config/corsOrigin")
const app = express();

// Render terminates TLS at its proxy, so without this `req.ip` is the proxy's
// address (rate limits would bucket every client together) and Express cannot
// tell that the original request was HTTPS.
app.set("trust proxy", 1);

app.use(
  helmet({
    // Uploaded covers and avatars are served from this API and rendered by the
    // SPA on a different origin, so the default same-origin policy is too strict.
    crossOriginResourcePolicy: { policy: "cross-origin" },
    contentSecurityPolicy: false,
  }),
);
// Lessons carry authored content blocks and optional visualScene graphs, so the
// default 100kb body cap is too small for a real curriculum save. 1mb is still
// bounded: Zod caps nodes, edges and every string field before persistence.
app.use(express.json({ limit: "1mb" }));
// Required by POST /refresh-token and POST /logout, which read the httpOnly
// refresh cookie. Without this the cookie is never parsed.
app.use(cookieParser());
app.use("/uploads", express.static(path.join(__dirname, "uploads")));
// Credentials are required for the refresh cookie, and that rules out a wildcard
// origin: the browser needs the exact origin echoed back.
app.use(cors({
  origin: corsOrigin,
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
  optionsSuccessStatus: 204,
  maxAge: 86400,
}));

app.get("/health", (req, res) => {
  res.status(200).json({ status: "ok" });
});

// Routes
app.use(userRoutes);
app.use(courseRoutes);
app.use(courseSectionRoutes);
app.use(lessonRoutes);
app.use(certificatesRoutes);
app.use(achievementRoutes);
app.use(analyticsRoutes);
app.use(adminlogRoutes);
app.use(blogsRoutes);
app.use(categoryRoutes);
app.use(enrollmentRoutes);
app.use(eventRoutes);
app.use(feedbackRoutes);
app.use(messagesRoutes);
app.use("/notifications", notificationRoutes);
app.use(reportRoutes);
app.use(resourceRoutes);
app.use(overviewRoutes);
app.use("/posts", postRoutes);
app.use("/progress", progressRoutes);
app.use(quizRoutes);
app.use("/communities", communityRoutes);
app.use("/activities", activityRoutes);
app.use(adminOverviewRoutes);
app.use(userSettingsRoutes)
app.use(platformRoutes)
app.use(linkMetadataRoutes)
app.use(lessonSourceRoutes)
app.use(linkHealthRoutes)
app.use(searchRoutes)
app.use(aiRoutes)
app.use(studyRoomRoutes)
app.use(skillTreeRoutes)
app.use(roadmapRoutes)
app.use(learningRoutes)

// Last in the chain: normalises AppError, zod, mongoose and cast failures into
// the same { success, message, errors } JSON shape the SPA already renders.
app.use(errorHandler)

module.exports = app;
