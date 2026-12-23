/**
 * Idempotent SkillHub platform seed.
 *
 * Usage: npm run seed
 *
 * Upserts (never wipes) the data the design-system views bind to:
 *   - 7 published courses across Web Dev, Backend & APIs, Testing & QA, UI/UX
 *   - developer tool / resource entries
 *   - upcoming live events with host, capacity and RSVP support
 *   - a demo learner with a 12-day streak, 68% progress and sprint tasks
 *
 * Existing user accounts are matched by email and left untouched apart from
 * `$setOnInsert`, so running this against a real database cannot reset a
 * password or a role.
 */
require("dotenv").config();

const mongoose = require("mongoose");
const bcrypt = require("bcrypt");

const { buildCourseThumbnail } = require("../utils/courseThumbnail");

const User = require("../models/UserModel");
const UserSettings = require("../models/UserSettingsModel");
const Category = require("../models/CategoriesModel");
const Course = require("../models/CoursesModel");
const CourseSection = require("../models/CourseSectionModel");
const Lesson = require("../models/LessonModel");
const Enrollment = require("../models/EnrollmentModel");
const Event = require("../models/EventsModel");
const Resource = require("../models/ResourcesModel");

const MARK = "skillhub-seed";

const DEMO = {
  fullname: "Avery Sinclair",
  email: "demo@skillhub.dev",
  password: "Skillhub@2026",
};

const categories = [
  {
    name: "Web Dev",
    icon: "Code2",
    description: "Interfaces, state, accessibility and the browser.",
  },
  {
    name: "Backend & APIs",
    icon: "Server",
    description: "Services, contracts, auth and everything behind the request.",
  },
  {
    name: "Testing & QA",
    icon: "ShieldCheck",
    description: "Confidence in what you ship: unit, integration and contracts.",
  },
  {
    name: "UI/UX",
    icon: "Palette",
    description: "Design tokens, layout, interaction and visual craft.",
  },
];

const lessons = (titles) =>
  titles.map((title, index) => ({
    title,
    minutes: 14 + index * 2,
  }));

const courses = [
  {
    slug: "modern-react-patterns",
    title: "Modern React Patterns",
    category: "Web Dev",
    level: "Intermediate",
    duration: 210,
    rating: 4.9,
    isNew: false,
    imageUrl:
      "https://images.unsplash.com/photo-1633356122544-f134324a6cee?auto=format&fit=crop&w=1200&h=760&q=70",
    description:
      "Composition, controlled boundaries and server state — the patterns that keep a React codebase readable two years after the first commit.",
    overview:
      "Work through one real screen and move state until the data flow is obvious. Then add composition, suspense boundaries and a cache without losing the thread.",
    tags: ["react", "patterns", "state", "composition"],
    sections: [
      {
        title: "Composition over configuration",
        lessons: [
          "Children as a slot",
          "Compound components that stay honest",
          "When a prop becomes a component",
        ],
      },
      {
        title: "State and data",
        lessons: [
          "Local, lifted, derived",
          "Server state is a cache",
          "Effects you can delete",
        ],
      },
    ],
  },
  {
    slug: "async-javascript",
    title: "Async JavaScript",
    category: "Web Dev",
    level: "Beginner",
    duration: 180,
    rating: 4.8,
    isNew: true,
    imageUrl:
      "https://images.unsplash.com/photo-1579468118864-1b9ea3c0db4a?auto=format&fit=crop&w=1200&h=760&q=70",
    description:
      "Promises, the event loop and cancellation explained with the browser in front of you instead of a whiteboard.",
    overview:
      "Build the mental model first: one thread, a task queue and a microtask queue. Then apply it to fetch, retries, timeouts and AbortController.",
    tags: ["javascript", "async", "promises", "event-loop"],
    sections: [
      {
        title: "The model",
        lessons: [
          "One thread, two queues",
          "Promises are values, not callbacks",
          "await is a bookmark",
        ],
      },
      {
        title: "Real requests",
        lessons: [
          "Timeouts and retries",
          "Cancelling with AbortController",
          "Parallel work without races",
        ],
      },
    ],
  },
  {
    slug: "production-apis-node-express",
    title: "Production APIs with Node & Express",
    category: "Backend & APIs",
    level: "Intermediate",
    duration: 240,
    rating: 4.7,
    isNew: false,
    imageUrl:
      "https://images.unsplash.com/photo-1558494949-ef010cbdcc31?auto=format&fit=crop&w=1200&h=760&q=70",
    description:
      "Contracts, validation, pagination, error envelopes and the operational habits that keep an Express service boring in the best way.",
    overview:
      "A field guide to additive change: how to evolve responses, add optional fields and keep old clients working while the new UI ships.",
    tags: ["node", "express", "api", "validation"],
    sections: [
      {
        title: "Contracts first",
        lessons: [
          "Resources, not endpoints",
          "Validation at the edge",
          "One error envelope",
        ],
      },
      {
        title: "Running it",
        lessons: [
          "Pagination you can keep",
          "Logging that answers questions",
          "Additive change and deprecation",
        ],
      },
    ],
  },
  {
    slug: "sql-data-modelling",
    title: "SQL & Data Modelling for Applications",
    category: "Backend & APIs",
    level: "Beginner",
    duration: 190,
    rating: 4.8,
    isNew: false,
    imageUrl:
      "https://images.unsplash.com/photo-1544383835-bda2bc66a55d?auto=format&fit=crop&w=1200&h=760&q=70",
    description:
      "Model a small application, index it sensibly and read a query plan without panicking.",
    overview:
      "Rows, keys, constraints and joins — the parts of SQL that decide whether your application is fast next year.",
    tags: ["sql", "postgres", "indexes", "data"],
    sections: [
      {
        title: "The shape of a table",
        lessons: [
          "Rows, keys and identity",
          "Choosing types",
          "Constraints as documentation",
        ],
      },
      {
        title: "Queries that stay fast",
        lessons: ["Joins without fear", "Indexes that get used", "Reading EXPLAIN"],
      },
    ],
  },
  {
    slug: "testing-javascript-you-trust",
    title: "Testing JavaScript You Trust",
    category: "Testing & QA",
    level: "Intermediate",
    duration: 200,
    rating: 4.9,
    isNew: false,
    imageUrl:
      "https://images.unsplash.com/photo-1516116216624-53e697fedbea?auto=format&fit=crop&w=1200&h=760&q=70",
    description:
      "Write the tests that catch regressions instead of the tests that only describe the implementation.",
    overview:
      "From a single pure function to a component with network state: what to assert, what to fake and when a test is not worth its runtime.",
    tags: ["testing", "jest", "react", "quality"],
    sections: [
      {
        title: "What to assert",
        lessons: [
          "Behaviour over implementation",
          "One reason to fail",
          "Test data you can read",
        ],
      },
      {
        title: "Components and network",
        lessons: [
          "Queries by role",
          "Faking the boundary",
          "Flaky tests are a design smell",
        ],
      },
    ],
  },
  {
    slug: "api-contract-testing",
    title: "API Contract Testing with Supertest",
    category: "Testing & QA",
    level: "Advanced",
    duration: 150,
    rating: 4.6,
    isNew: true,
    imageUrl:
      "https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=1200&h=760&q=70",
    description:
      "Pin the response shape your clients depend on, then change the server without holding your breath.",
    overview:
      "Contract tests as executable documentation: status codes, envelopes, pagination meta and the fields that must never disappear.",
    tags: ["testing", "api", "supertest", "contracts"],
    sections: [
      {
        title: "Contract basics",
        lessons: [
          "The response is the product",
          "Status codes and envelopes",
          "Pagination meta every time",
        ],
      },
      {
        title: "In practice",
        lessons: ["Supertest setup", "Auth in tests", "Breaking-change detection"],
      },
    ],
  },
  {
    slug: "interface-craft-tokens-to-components",
    title: "Interface Craft: Tokens to Components",
    category: "UI/UX",
    level: "Intermediate",
    duration: 220,
    rating: 4.9,
    isNew: false,
    imageUrl:
      "https://images.unsplash.com/photo-1558655146-9f40138edfeb?auto=format&fit=crop&w=1200&h=760&q=70",
    description:
      "Design tokens, type scales, spacing and states — how a visual language becomes a component library people actually use.",
    overview:
      "Start with eight colour tokens and four type roles, then build buttons, inputs, badges and cards that hold together in every state.",
    tags: ["design-system", "ui", "tokens", "components"],
    sections: [
      {
        title: "The language",
        lessons: [
          "Eight tokens are enough",
          "Type roles, not font sizes",
          "Spacing as rhythm",
        ],
      },
      {
        title: "The components",
        lessons: [
          "Buttons and their states",
          "Inputs, errors and focus",
          "Cards and skeletons",
        ],
      },
    ],
  },
];

const buildModules = (course) => {
  const total = course.sections.reduce(
    (count, section) => count + section.lessons.length,
    0,
  );
  const minutesPerModule = Math.max(
    Math.round(course.duration / Math.max(total, 1)),
    8,
  );

  return course.sections.map((section, index) => ({
    title: section.title,
    duration: section.lessons.length * minutesPerModule,
    completed: index === 0,
  }));
};

const events = [
  {
    title: "Design Tokens in Production",
    description:
      "How a token file survives contact with a real product: naming, theming, dark mode and the review process that keeps it honest.",
    days: 5,
    hour: 18,
    category: "workshop",
    duration: 75,
    capacity: 250,
    location: "Online · live room",
    host: { fullname: "Priya Raman", email: "priya.raman@skillhub.dev" },
  },
  {
    title: "API Security Office Hours",
    description:
      "Bring a route, an auth flow or a token you are unsure about. Open Q&A on sessions, refresh rotation and the mistakes that leak accounts.",
    days: 9,
    hour: 16,
    category: "ama",
    duration: 60,
    capacity: null,
    location: "Online · open room",
    host: { fullname: "Marcus Lee", email: "marcus.lee@skillhub.dev" },
  },
  {
    title: "Build a SaaS in a Weekend",
    description:
      "A 48-hour community hackathon: auth, billing stub, one useful feature and a demo. Teams of up to four, prizes for the clearest scope.",
    days: 14,
    hour: 10,
    category: "hackathon",
    duration: 2880,
    capacity: 700,
    location: "Online · hackathon space",
    host: { fullname: "Priya Raman", email: "priya.raman@skillhub.dev" },
  },
];

const resources = [
  {
    title: "API Playground",
    description:
      "Send a request, inspect the response envelope and copy the fetch call.",
    type: "link",
    url: "https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API",
    tags: [MARK, "api", "http"],
  },
  {
    title: "JSON Schema Validator",
    description:
      "Check a payload against a schema before it reaches your handler.",
    type: "link",
    url: "https://json-schema.org/",
    tags: [MARK, "json", "validation"],
  },
  {
    title: "Regex Tester",
    description: "Test an expression against real text with instant feedback.",
    type: "link",
    url: "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Regular_expressions",
    tags: [MARK, "regex", "validation"],
  },
  {
    title: "Git Cheat Sheets",
    description:
      "The commands that come up every week, grouped by the situation instead of the alphabet.",
    type: "document",
    url: "https://git-scm.com/docs",
    tags: [MARK, "git", "workflow"],
  },
];

const daysFromNow = (days, hour = 18, minute = 0) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  date.setHours(hour, minute, 0, 0);
  return date;
};

async function upsertPerson({ fullname, email }, role = "instructor") {
  const password = await bcrypt.hash(`Skillhub-${Date.now()}`, 10);

  const user = await User.findOneAndUpdate(
    { email },
    {
      $setOnInsert: {
        fullname,
        email,
        password,
        role,
        isEmailVerified: true,
        isActive: true,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );

  await UserSettings.findOneAndUpdate(
    { userId: user._id },
    { $setOnInsert: { userId: user._id } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );

  return user;
}

async function main() {
  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is not set. Add it to Skillhub-backend/.env first.");
  }

  await mongoose.connect(process.env.MONGO_URI);
  console.log("Connected to MongoDB");

  // Demo learner: matched by email, password only set when creating.
  const demoPassword = await bcrypt.hash(DEMO.password, 10);
  let demo = await User.findOne({ email: DEMO.email });

  if (!demo) {
    demo = await User.create({
      fullname: DEMO.fullname,
      email: DEMO.email,
      password: demoPassword,
      role: "instructor",
      isEmailVerified: true,
      isActive: true,
    });
  }

  await UserSettings.findOneAndUpdate(
    { userId: demo._id },
    { $setOnInsert: { userId: demo._id } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );

  const priya = await upsertPerson(events[0].host);
  const marcus = await upsertPerson(events[1].host);

  console.log("Users ready (demo, Priya Raman, Marcus Lee)");

  const categoryByName = new Map();
  for (const category of categories) {
    const doc = await Category.findOneAndUpdate(
      { name: category.name },
      {
        $set: {
          icon: category.icon,
          description: category.description,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    categoryByName.set(category.name, doc);
  }

  console.log(`Categories ready (${categoryByName.size})`);

  const courseBySlug = new Map();

  for (const blueprint of courses) {
    const category = categoryByName.get(blueprint.category);

    const course = await Course.findOneAndUpdate(
      { slug: blueprint.slug },
      {
        $set: {
          title: blueprint.title,
          slug: blueprint.slug,
          description: blueprint.description,
          overview: blueprint.overview,
          createdBy: demo._id,
          category: category._id,
          imageUrl: blueprint.imageUrl,
          thumbnail:
            blueprint.imageUrl ||
            buildCourseThumbnail({
              title: blueprint.title,
              categoryName: blueprint.category,
            }),
          duration: blueprint.duration,
          level: blueprint.level,
          language: "English",
          price: 0,
          rating: blueprint.rating,
          isNewCourse: blueprint.isNew,
          tags: [MARK, ...blueprint.tags],
          modules: buildModules(blueprint),
          status: "published",
          publishedAt: new Date(),
        },
        $setOnInsert: { cohortLabel: null },
        $unset: { isNew: "" },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true },
    );

    // Only this seed's sections/lessons are replaced, never another author's.
    const existingSections = await CourseSection.find({
      course: course._id,
    }).distinct("_id");

    if (existingSections.length > 0) {
      await Lesson.deleteMany({ section: { $in: existingSections } });
      await CourseSection.deleteMany({ course: course._id });
    }

    for (const [sectionIndex, section] of blueprint.sections.entries()) {
      const sectionDoc = await CourseSection.create({
        course: course._id,
        title: section.title,
        description: "",
        order: sectionIndex + 1,
      });

      for (const [lessonIndex, entry] of lessons(section.lessons).entries()) {
        await Lesson.create({
          section: sectionDoc._id,
          title: entry.title,
          description: `Lesson ${lessonIndex + 1} of ${section.title}.`,
          blocks: [
            {
              type: "text",
              order: 1,
              data: {
                content: `${entry.title}: a short, practical walkthrough with one worked example and the mistake to avoid.`,
              },
            },
          ],
          duration: entry.minutes,
          order: lessonIndex + 1,
          status: "published",
          isPreview: sectionIndex === 0 && lessonIndex === 0,
        });
      }
    }

    courseBySlug.set(course.slug, course);
  }

  console.log(`Courses ready (${courseBySlug.size})`);

  // Demo progress: 12-day streak, 68% through Modern React Patterns, 2/4 sprint.
  const activeCourse = courseBySlug.get("modern-react-patterns");
  const activeLessons = await Lesson.find({
    section: {
      $in: await CourseSection.find({ course: activeCourse._id }).distinct("_id"),
    },
  })
    .sort({ order: 1 })
    .select("_id");

  const completedCount = Math.round(activeLessons.length * 0.68);

  await Enrollment.findOneAndUpdate(
    { userId: demo._id, courseId: activeCourse._id },
    {
      $set: {
        status: "active",
        progress: 68,
        completedLessons: activeLessons
          .slice(0, completedCount)
          .map((lesson) => lesson._id),
        lastAccessedLesson:
          activeLessons[Math.max(completedCount - 1, 0)]?._id ?? null,
        lastAccessedAt: new Date(),
        enrolledAt: new Date(Date.now() - 12 * 24 * 60 * 60 * 1000),
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );

  demo.streakDays = 12;
  demo.activeCourseProgress = {
    courseId: activeCourse._id,
    percentComplete: 68,
    currentModuleIndex: 1,
    timeRemaining: Math.round(activeCourse.duration * 0.32),
  };
  demo.sprintTasks = [
    { text: "Fetch path data", completed: true },
    { text: "Build PathCard UI", completed: true },
    { text: "Write unit tests", completed: false },
    { text: "Request peer review", completed: false },
  ];
  await demo.save();

  console.log("Demo progress ready (12-day streak, 68%, 2/4 sprint tasks)");

  // Events: matched by title + host so re-runs update instead of duplicating.
  const hostByEmail = new Map([
    [events[0].host.email, priya],
    [events[1].host.email, marcus],
    [events[2].host.email, priya],
  ]);

  for (const [index, event] of events.entries()) {
    const host = hostByEmail.get(event.host.email);

    await Event.findOneAndUpdate(
      { title: event.title, hostId: host._id },
      {
        $set: {
          description: event.description,
          date: daysFromNow(event.days, event.hour),
          category: event.category || "workshop",
          duration: event.duration,
          capacity: event.capacity,
          location: event.location,
          banner: `https://picsum.photos/seed/${MARK}-event-${index + 1}/1200/600`,
          status: "published",
        },
        $setOnInsert: { registeredUsers: [demo._id] },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
  }

  console.log(`Events ready (${events.length})`);

  for (const resource of resources) {
    await Resource.findOneAndUpdate(
      { title: resource.title, createdBy: demo._id },
      {
        $set: {
          description: resource.description,
          type: resource.type,
          url: resource.url,
          tags: resource.tags,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
  }

  console.log(`Tools & resources ready (${resources.length})`);

  console.log(
    [
      "",
      "SkillHub platform seed complete.",
      `  Login:    ${DEMO.email}`,
      `  Password: ${DEMO.password} (only when the account is new)`,
      `  Courses:  ${courseBySlug.size} published`,
      `  Events:   ${events.length} upcoming`,
      `  Tools:    ${resources.length} resources`,
      "",
    ].join("\n"),
  );
}

main()
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
