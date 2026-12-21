const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const CourseModel = require("../models/CoursesModel");
const CategoriesModel = require("../models/CategoriesModel");
const CourseSectionModel = require("../models/CourseSectionModel");
const LessonModel = require("../models/LessonModel");
const EnrollmentModel = require("../models/EnrollmentModel");
const { PutObjectCommand } = require("@aws-sdk/client-s3");

const s3 = require("../config/s3");
const AppError = require("../utils/AppError");
const SearchIndexService = require("./SearchIndexService");
const {
  buildCourseThumbnail,
  isGeneratedThumbnail,
} = require("../utils/courseThumbnail");
const { findUnsplashCover } = require("./UnsplashService");

const uploadsRoot = path.join(__dirname, "..", "uploads");
const thumbnailExtensions = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/avif": ".avif",
};

/** "200" -> "3h 20m" for the design-system cards. */
const formatDuration = (minutes) => {
  const value = Number(minutes) || 0;

  if (value <= 0) return null;
  if (value < 60) return `${value}m`;

  const hours = Math.floor(value / 60);
  const rest = value % 60;

  return rest > 0 ? `${hours}h ${rest}m` : `${hours}h`;
};

const slugify = (value = "") =>
  String(value)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);

/** Stable, non-colliding slug for authored courses. */
const buildSlug = async (title, courseId = null) => {
  const base = slugify(title) || "course";
  let candidate = base;
  let counter = 2;

  while (
    await CourseModel.exists({ slug: candidate, _id: { $ne: courseId } })
  ) {
    candidate = `${base}-${counter}`;
    counter += 1;
  }

  return candidate;
};

/**
 * Stores the thumbnail on local disk under /uploads. Used when S3 is not
 * configured (or the upload fails) so course creation works out of the box.
 */
const storeThumbnailLocally = async (file) => {
  const directory = path.join(uploadsRoot, "course-thumbnails");
  await fs.promises.mkdir(directory, { recursive: true });

  const extension = thumbnailExtensions[file.mimetype] || ".jpg";
  const fileName = `${Date.now()}-${crypto.randomBytes(6).toString("hex")}${extension}`;

  await fs.promises.writeFile(path.join(directory, fileName), file.buffer);

  return `/uploads/course-thumbnails/${fileName}`;
};

/** Category label used by the generated cover art. */
const categoryNameFor = async (categoryId) => {
  if (!categoryId) return "";

  const category = await CategoriesModel.findById(categoryId)
    .select("name")
    .lean();

  return category?.name || "";
};

/**
 * Cover used when the author did not upload one: an Unsplash photo that
 * matches the title when a key is configured, otherwise the generated SVG.
 */
const generatedThumbnail = async (title, categoryId) => {
  const unsplashCover = await findUnsplashCover(title);
  if (unsplashCover) return unsplashCover;

  return buildCourseThumbnail({
    title,
    categoryName: await categoryNameFor(categoryId),
  });
};

const s3IsConfigured = () =>
  Boolean(
    process.env.AWS_BUCKET_NAME &&
      process.env.AWS_ACCESS_KEY_ID &&
      process.env.AWS_SECRET_ACCESS_KEY &&
      process.env.AWS_REGION,
  );

const createCourse = async (userId, courseData) => {
  // The cover is settled here rather than left to each view, so every surface
  // that reads a course already has one to render.
  const thumbnail =
    courseData.imageUrl ||
    (await generatedThumbnail(courseData.title, courseData.category));

  const course = await CourseModel.create({
    ...courseData,
    thumbnail,
    createdBy: userId,
    status: "draft",
    slug: courseData.slug || (await buildSlug(courseData.title)),
  });

  // Search and duplicate checks read the vector index; a failure here must not
  // fail the create, because the indexing job will retry it.
  await SearchIndexService.safeIndex(
    SearchIndexService.indexCourse(course),
    `course ${course._id}`,
  );

  return course;
};

const uploadCourseThumbnail = async (courseId, userId, file) => {
  if (!file) {
    throw new AppError("No file uploaded", 400);
  }

  const course = await CourseModel.findById(courseId);
  if (!course) {
    throw new AppError("Course not found", 404);
  }

  if (course.createdBy.toString() !== userId.toString()) {
    throw new AppError("You are not authorized to update this course", 403);
  }

  let imageUrl = null;

  if (s3IsConfigured() && process.env.UPLOAD_DRIVER !== "local") {
    try {
      const fileName = `course-thumbnails/${Date.now()}-${crypto
        .randomBytes(6)
        .toString("hex")}${thumbnailExtensions[file.mimetype] || ".jpg"}`;

      await s3.send(
        new PutObjectCommand({
          Bucket: process.env.AWS_BUCKET_NAME,
          Key: fileName,
          Body: file.buffer,
          ContentType: file.mimetype,
        }),
      );

      imageUrl =
        `https://${process.env.AWS_BUCKET_NAME}.s3.` +
        `${process.env.AWS_REGION}.amazonaws.com/${fileName}`;
    } catch (error) {
      imageUrl = null;
    }
  }

  if (!imageUrl) {
    imageUrl = await storeThumbnailLocally(file);
  }

  course.imageUrl = imageUrl;
  course.thumbnail = imageUrl;
  await course.save();

  return course;
};

/**
 * Attaches catalogue metadata (sections, published lessons, learners) so list
 * and detail views can render real counts instead of inventing them.
 */
const withCourseStats = async (courses) => {
  const list = courses.map((course) =>
    course?.toObject ? course.toObject() : course,
  );
  const ids = list.map((course) => course?._id).filter(Boolean);

  if (ids.length === 0) return list;

  const sections = await CourseSectionModel.find({ course: { $in: ids } })
    .select("_id course")
    .lean();
  const sectionIds = sections.map((section) => section._id);

  const lessons = sectionIds.length
    ? await LessonModel.find({
        section: { $in: sectionIds },
      })
        .select("_id section status")
        .lean()
    : [];

  const sectionCourse = new Map(
    sections.map((section) => [String(section._id), String(section.course)]),
  );

  const sectionCountByCourse = new Map();
  sections.forEach((section) => {
    const key = String(section.course);
    sectionCountByCourse.set(key, (sectionCountByCourse.get(key) || 0) + 1);
  });

  const lessonCountByCourse = new Map();
  const totalLessonCountByCourse = new Map();
  lessons.forEach((lesson) => {
    const key = sectionCourse.get(String(lesson.section));
    if (!key) return;

    totalLessonCountByCourse.set(
      key,
      (totalLessonCountByCourse.get(key) || 0) + 1,
    );

    if (lesson.status === "published") {
      lessonCountByCourse.set(key, (lessonCountByCourse.get(key) || 0) + 1);
    }
  });

  const enrollmentCounts = await EnrollmentModel.aggregate([
    { $match: { courseId: { $in: ids } } },
    { $group: { _id: "$courseId", count: { $sum: 1 } } },
  ]);
  const learnerCountByCourse = new Map(
    enrollmentCounts.map((row) => [String(row._id), row.count]),
  );

  return list.map((course) => {
    const created = course.createdAt ? new Date(course.createdAt) : null;
    const isRecent =
      created && Date.now() - created.getTime() < 30 * 24 * 60 * 60 * 1000;
    const rating = Number(course.rating);

    return {
      ...course,
      // Design-system fields with safe fallbacks for legacy rows.
      slug: course.slug || slugify(course.title || ""),
      thumbnail: course.thumbnail || course.imageUrl || null,
      // No invented score: a course without reviews reports `null` so the UI
      // can omit the rating entirely instead of showing a fabricated number.
      rating: Number.isFinite(rating) && rating > 0 ? rating : null,
      isNew: Boolean(course.isNewCourse) || Boolean(isRecent),
      durationLabel: formatDuration(course.duration),
      sectionCount: sectionCountByCourse.get(String(course._id)) || 0,
      lessonCount: lessonCountByCourse.get(String(course._id)) || 0,
      totalLessonCount: totalLessonCountByCourse.get(String(course._id)) || 0,
      enrollmentCount: learnerCountByCourse.get(String(course._id)) || 0,
    };
  });
};

const courseListQuery = (filter, sortOption, skip, limit) =>
  CourseModel.find(filter)
    .populate("createdBy", "fullname email avatar")
    .populate("category", "name")
    .sort(sortOption)
    .skip(skip)
    .limit(limit);

const getCourses = async ({page=1,limit=10,search,category,level,language,sort="newest"}={}) => {
  const skip = (page - 1) * limit;

  const filter = {
    status:"published"
  };

  let sortOption = { createdAt: -1};

  if(sort === "oldest"){
    sortOption = {createdAt: 1}
  }

  if(sort === "price_low"){
    sortOption = {price: 1};
  }

  if(sort === "price_high"){
    sortOption = {price: -1};
  }

  
  if(search){
   filter.$or = [
     { title: {$regex: search,$options: "i"}},
     { description: {$regex: search,$options: "i"}},
     { overview: {$regex: search,$options: "i"}},
     { tags: {$regex: search,$options: "i"}}
    ]
  }

  if(category){
    filter.category = category;
  }

  if(level){
    filter.level = level;
  }

  if(language){
    filter.language = language;
  }

  const [courses,total] = await Promise.all([
    courseListQuery(filter, sortOption, skip, limit),
    CourseModel.countDocuments(filter)
  ]);


  const totalPages = Math.ceil(total/limit);
  return {
    courses: await withCourseStats(courses),
    pagination:{
      page,
      limit,
      total,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1 && total > 0,
    }
  }
};

/**
 * Public preview of the catalogue for the landing page. Deliberately does not
 * require a session and only exposes published courses.
 */
const getFeaturedCourses = async (limit = 3) => {
  const courses = await CourseModel.find({ status: "published" })
    .populate("createdBy", "fullname avatar role")
    .populate("category", "name")
    .sort({ createdAt: -1 })
    .limit(Math.min(Math.max(Number(limit) || 3, 1), 12));

  return withCourseStats(courses);
};

const getCourseById = async (courseId) => {
  const course = await CourseModel.findById({
    _id: courseId,
    status: "published",
  })
    .populate("createdBy", "fullname email avatar")
    .populate("category", "name");

  if (!course) {
    throw new AppError("Course not found", 404);
  }

  const [shaped] = await withCourseStats([course]);
  return shaped;
};

const getMyCourses = async (userId) => {
  const courses = await CourseModel.find({
    createdBy: userId,
  })
    .populate("createdBy", "fullname email avatar")
    .populate("category", "name")
    .sort({ updatedAt: -1 });

  return withCourseStats(courses);
};

/**
 * Creator view of a single course. Unlike the public detail endpoint this
 * returns drafts and archived courses, but only to their owner.
 */
const getCourseForOwner = async (courseId, userId) => {
  const course = await CourseModel.findById(courseId)
    .populate("createdBy", "fullname email avatar")
    .populate("category", "name");

  if (!course) {
    throw new AppError("Course not found", 404);
  }

  const ownerId = String(course.createdBy?._id ?? course.createdBy);
  if (ownerId !== String(userId)) {
    throw new AppError("You are not authorized to manage this course", 403);
  }

  const [shaped] = await withCourseStats([course]);
  return shaped;
};

const updateCourse = async (courseId, userId, updateData) => {
  const course = await CourseModel.findById(courseId);
  if (!course) {
    throw new AppError("Course not found", 404);
  }

  if (course.createdBy.toString() !== userId.toString()) {
    throw new AppError("You are not authorized to update this course", 403);
  }

  // A renamed course keeps a real cover but regenerates its derived one; a
  // course without any cover gets one on the next save.
  const updates = { ...updateData };
  const nextTitle = updates.title ?? course.title;

  if (updates.imageUrl) {
    updates.thumbnail = updates.imageUrl;
  } else if (!course.thumbnail || isGeneratedThumbnail(course.thumbnail)) {
    updates.thumbnail = await generatedThumbnail(
      nextTitle,
      updates.category ?? course.category,
    );
  }

  const updatedCourse = await CourseModel.findByIdAndUpdate(
    courseId,
    updates,
    { new: true, runValidators: true },
  )
    .populate("createdBy", "fullname email")
    .populate("category", "name");

  await SearchIndexService.safeIndex(
    SearchIndexService.indexCourse(updatedCourse),
    `course ${courseId}`,
  );

  return updatedCourse;
};

const publishCourse = async (courseId, userId) => {
  const course = await CourseModel.findById(courseId);

  if (!course) {
    throw new AppError("Course not found", 404);
  }

  if (course.createdBy.toString() !== userId.toString()) {
    throw new AppError("You are not authorized to publish this course", 403);
  }

  if (course.status === "published") {
    throw new AppError("Course is already published", 400);
  }

  if (course.status === "archived") {
    throw new AppError("Archived course cannot be published", 400);
  }

  course.status = "published";
  if (!course.publishedAt) {
    course.publishedAt = new Date();
  }

  await course.save();

  await SearchIndexService.safeIndex(
    SearchIndexService.indexCourse(course),
    `course ${courseId}`,
  );

  return course;
};

const archiveCourse = async (courseId, userId) => {
  const course = await CourseModel.findById(courseId);

  if (!course) {
    throw new AppError("Course not found", 404);
  }

  if (course.createdBy.toString() !== userId.toString()) {
    throw new AppError(
      "You are not authorized to archive this course",
      403,
    );
  }

  if (course.status === "archived") {
    throw new AppError(
      "Course is already archived",
      400,
    );
  }

  course.status = "archived";

  await course.save();

  return course;
};

const deleteCourse = async (courseId, userId) => {
  const course = await CourseModel.findById(courseId);
  if (!course) {
    throw new AppError("Course not found", 404);
  }

  if (course.createdBy.toString() !== userId.toString()) {
    throw new AppError("You are not authorized to delete this course", 403);
  }

  await CourseModel.findByIdAndDelete(courseId);
};

module.exports = {
  createCourse,
  uploadCourseThumbnail,
  getCourses,
  getFeaturedCourses,
  getCourseById,
  getCourseForOwner,
  getMyCourses,
  updateCourse,
  publishCourse,
  archiveCourse,
  deleteCourse,
};
