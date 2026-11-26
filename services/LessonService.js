const LessonModel = require("../models/LessonModel");
const CourseSectionModel = require("../models/CourseSectionModel");
const CourseModel = require("../models/CoursesModel");
const ResourceModel = require("../models/ResourcesModel");

const AppError = require("../utils/AppError");

const verifyResourceReferences = async(blocks = []) => {
  const resourceIds = blocks
  .filter((block) => block.type === "resource")
  .map((block) => block.data.resourceId);

  if(resourceIds.length === 0){
    return;
  }

  const resources = await ResourceModel.find({
    _id: { $in: resourceIds}
  }).select("_id");

  const existingIds = new Set(
    resources.map((resource) => resource._id.toString())
  )

  const missingResourceId = resourceIds.find(
    (resourceId) => !existingIds.has(resourceId.toString())
  );

  if(missingResourceId){
    throw new AppError(
      `Resource not found: ${missingResourceId}`,
    )
  }
}

const verifySectionOwnership = async (sectionId, userId) => {
  const section = await CourseSectionModel.findById(sectionId).select("course",);
  if (!section) {
    throw new AppError("Course section not found", 404);
  }

  const course = await CourseModel.findById(section.course).select("createdBy",);
  if (!course) {
    throw new AppError("Course not found", 404);
  }

  if (course.createdBy.toString() !== userId.toString()) {
    throw new AppError(
      "You are not authorized to manage this course",
      403,
    );
  }

  return section;
};

const createLesson = async (sectionId, userId, lessonData) => {
  await verifySectionOwnership(sectionId, userId);

  await verifyResourceReferences(lessonData.blocks);

  // A deleted lesson leaves a gap, so a count-based order can collide. Use the
  // requested position when free, otherwise append after the last lesson.
  let order = lessonData.order;
  const existingLesson = await LessonModel.findOne({ section: sectionId, order });

  if (existingLesson) {
    const lastLesson = await LessonModel.findOne({ section: sectionId })
      .sort({ order: -1 })
      .select("order");

    order = (lastLesson?.order || 0) + 1;
  }

  return await LessonModel.create({
    ...lessonData,
    order,
    section: sectionId,
  });
};

const getSectionLessons = async (
  sectionId,
  { includeDrafts = false, userId } = {},
) => {
  const section = await CourseSectionModel.findById(sectionId).select("_id");
  if (!section) {
    throw new AppError("Course section not found", 404);
  }

  if (includeDrafts) {
    if (!userId) {
      throw new AppError("Authentication required", 401);
    }

    // The creator studio needs drafts too; only the course owner may ask.
    await verifySectionOwnership(sectionId, userId);

    return await LessonModel.find({ section: sectionId }).sort({
      order: 1,
      createdAt: 1,
    });
  }

  return await LessonModel.find({
    section: sectionId,
    status: "published",
  }).sort({order: 1,createdAt: 1,});
};

const getLessonById = async (lessonId) => {
  const lesson = await LessonModel.findOne({
    _id: lessonId,
    status: "published",
  });

  if (!lesson) {
    throw new AppError("Lesson not found", 404);
  }
  return lesson;
};

const updateLesson = async (lessonId, userId, updateData) => {
  const lesson = await LessonModel.findById(lessonId);
  if (!lesson) {
    throw new AppError("Lesson not found", 404);
  }

  await verifySectionOwnership(lesson.section, userId);

  if(updateData.blocks !== undefined){
    await verifyResourceReferences(updateData.blocks);
  }

  if (updateData.order !== undefined) {
    const existingLesson = await LessonModel.findOne({
      section: lesson.section,
      order: updateData.order,
      _id: { $ne: lessonId },
    });

    if (existingLesson) {
      throw new AppError("A lesson with this order already exists in this section",409,);
    }
  }

  return await LessonModel.findByIdAndUpdate(
    lessonId,
    updateData,
    {
      new: true,
      runValidators: true,
    },
  );
};

const publishLesson = async (lessonId, userId) => {
  const lesson = await LessonModel.findById(lessonId);
  if (!lesson) {
    throw new AppError("Lesson not found", 404);
  }

  await verifySectionOwnership(lesson.section, userId);

  if (lesson.status === "published") {
    throw new AppError("Lesson is already published", 400);
  }

  lesson.status = "published";

  await lesson.save();
  return lesson;
};

const REORDER_OFFSET = 100000;

/**
 * Persist a new lesson order inside one section. `ids` must name every lesson
 * in the section exactly once. Mirrors the section reorder strategy so the
 * unique (section, order) index is never violated mid-write.
 */
const reorderLessons = async (sectionId, userId, ids) => {
  await verifySectionOwnership(sectionId, userId);

  const lessons = await LessonModel.find({ section: sectionId }).select("_id");

  const existingIds = new Set(lessons.map((lesson) => lesson._id.toString()));
  const uniqueIds = new Set(ids.map((id) => id.toString()));

  if (
    uniqueIds.size !== ids.length ||
    ids.length !== lessons.length ||
    ids.some((id) => !existingIds.has(id.toString()))
  ) {
    throw new AppError(
      "The reorder list must contain every lesson in this section exactly once",
      400,
    );
  }

  await LessonModel.bulkWrite(
    ids.map((id, index) => ({
      updateOne: {
        filter: { _id: id },
        update: { $set: { order: REORDER_OFFSET + index + 1 } },
      },
    })),
    { ordered: true },
  );

  await LessonModel.bulkWrite(
    ids.map((id, index) => ({
      updateOne: {
        filter: { _id: id },
        update: { $set: { order: index + 1 } },
      },
    })),
    { ordered: true },
  );

  return await LessonModel.find({ section: sectionId }).sort({ order: 1 });
};

const deleteLesson = async (lessonId, userId) => {
  const lesson = await LessonModel.findById(lessonId);
  if (!lesson) {
    throw new AppError("Lesson not found", 404);
  }

  await verifySectionOwnership(lesson.section, userId);

  await LessonModel.findByIdAndDelete(lessonId);
};

module.exports = {
  createLesson,
  getSectionLessons,
  getLessonById,
  updateLesson,
  publishLesson,
  reorderLessons,
  deleteLesson,
};