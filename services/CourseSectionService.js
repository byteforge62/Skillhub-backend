const CourseSectionModel = require("../models/CourseSectionModel");
const CourseModel = require("../models/CoursesModel");
const AppError = require("../utils/AppError");

const verifyCourseOwnership = async (courseId,userId) => {
    const course = await CourseModel.findById(courseId).select("createdBy");
    if(!course){
        throw new AppError("Course not found",404);
    }

    if(course.createdBy.toString() !== userId.toString()){
        throw new AppError("You are not authorized to manage this course",403);
    }

    return course;
}

const createSection = async(courseId,userId,sectionData) => {
    const {title,description} = sectionData;

    await verifyCourseOwnership(courseId,userId);

    // Deleting a section leaves a gap in the order sequence, so a count-based
    // position can collide. Keep the requested position when it is free and
    // otherwise append after the current last section.
    let order = sectionData.order;
    const existingSection = await CourseSectionModel.findOne({course: courseId,order});

    if(existingSection){
        const lastSection = await CourseSectionModel.findOne({course: courseId})
            .sort({ order: -1 })
            .select("order");

        order = (lastSection?.order || 0) + 1;
    }

    return await CourseSectionModel.create({
        course: courseId,
        title,
        description,
        order,
    })
}

const getCourseSections = async(courseId) => {
    const course = await CourseModel.findById(courseId).select("_id");
    if(!course){
        throw new AppError("Course not found",404);
    }

    return await CourseSectionModel.find({course: courseId}).sort({order:1,createdAt:1});
}

const updateSection = async(sectionId,userId,updateData) => {
    const section = await CourseSectionModel.findById(sectionId);
    if(!section){
        throw new AppError("Section not found",404);
    }

    await verifyCourseOwnership(section.course,userId);

    if(updateData.order !== undefined){
        const existingSection = await CourseSectionModel.findOne({
            course: section.course,
            order: updateData.order,
            _id:{$ne:sectionId},
        });

        if(existingSection){
            throw new AppError("A section with this order already exists in this course",409);
        }
    }

    return await CourseSectionModel.findByIdAndUpdate(
        sectionId,
        updateData,
        {
            new:true,
            runValidators: true,
        }
    )
}

const REORDER_OFFSET = 100000;

/**
 * Persist a new section order. `ids` is the complete, ordered list of the
 * course's sections — anything else is rejected so a partial reorder can never
 * corrupt the curriculum. Two bulk writes are used because (course, order) is
 * unique: the first parks every row above the live range, the second writes the
 * final positions. If the second write fails the parked order is still the
 * requested order, so the list stays readable instead of half-shuffled.
 */
const reorderSections = async(courseId, userId, ids) => {
    await verifyCourseOwnership(courseId, userId);

    const sections = await CourseSectionModel.find({ course: courseId }).select("_id");

    const existingIds = new Set(sections.map((section) => section._id.toString()));
    const uniqueIds = new Set(ids.map((id) => id.toString()));

    if (
        uniqueIds.size !== ids.length ||
        ids.length !== sections.length ||
        ids.some((id) => !existingIds.has(id.toString()))
    ) {
        throw new AppError(
            "The reorder list must contain every section in this course exactly once",
            400,
        );
    }

    await CourseSectionModel.bulkWrite(
        ids.map((id, index) => ({
            updateOne: {
                filter: { _id: id },
                update: { $set: { order: REORDER_OFFSET + index + 1 } },
            },
        })),
        { ordered: true },
    );

    await CourseSectionModel.bulkWrite(
        ids.map((id, index) => ({
            updateOne: {
                filter: { _id: id },
                update: { $set: { order: index + 1 } },
            },
        })),
        { ordered: true },
    );

    return await CourseSectionModel.find({ course: courseId }).sort({ order: 1 });
};

const deleteSection = async(sectionId,userId) => {
    const section = await CourseSectionModel.findById(sectionId);
    if(!section){
        throw new AppError("Section not found",404);
    }

    await verifyCourseOwnership(section.course,userId);

    await CourseSectionModel.findByIdAndDelete(sectionId);
}

module.exports = {
    createSection,
    getCourseSections,
    updateSection,
    reorderSections,
    deleteSection
}