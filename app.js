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
const linkHealthRoutes = require("./routes/LinkHealthRoutes")
const searchRoutes = require("./routes/SearchRoutes")
const aiRoutes = require("./routes/AiRoutes")
const studyRoomRoutes = require("./routes/StudyRoomRoutes")
const skillTreeRoutes = require("./routes/SkillTreeRoutes")
const errorHandler = require("./middleware/errorHandler")
const app = express();

app.use(
  helmet({
    // Uploaded covers and avatars are served from this API and rendered by the
    // SPA on a different origin, so the default same-origin policy is too strict.
    crossOriginResourcePolicy: { policy: "cross-origin" },
    contentSecurityPolicy: false,
  }),
);
app.use(express.json());
// Required by POST /refresh-token and POST /logout, which read the httpOnly
// refresh cookie. Without this the cookie is never parsed.
app.use(cookieParser());
app.use("/uploads", express.static(path.join(__dirname, "uploads")));
// Credentials are required for the refresh cookie, and that rules out a wildcard
// origin: the browser needs the exact origin echoed back.
app.use(cors({
  origin: (origin, callback) => {
    const allowedOrigins = [
      process.env.CLIENT_URL,
      "http://localhost:5173",
      "http://localhost:3000"
    ].filter(Boolean);

    // Vite is served from either hostname during local development, and the
    // preview panel uses 127.0.0.1. Treat both loopback spellings as the same
    // origin so public pages such as the landing page can load their data.
    const isLoopback = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(
      origin || "",
    );

    if (!origin || allowedOrigins.includes(origin) || isLoopback) {
      callback(null, true);
    } else {
      callback(new Error("Not allowed by CORS"));
    }
  },
  credentials: true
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
app.use(linkHealthRoutes)
app.use(searchRoutes)
app.use(aiRoutes)
app.use(studyRoomRoutes)
app.use(skillTreeRoutes)

// Last in the chain: normalises AppError, zod, mongoose and cast failures into
// the same { success, message, errors } JSON shape the SPA already renders.
app.use(errorHandler)

module.exports = app;
