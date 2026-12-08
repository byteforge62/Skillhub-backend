require("dotenv").config();

const mongoose = require("mongoose");

const CourseModel = require("../models/CoursesModel");
const CategoriesModel = require("../models/CategoriesModel");
const {
  buildCourseThumbnail,
} = require("../utils/courseThumbnail");

/**
 * Gives every course that predates the generated-cover change the same cover it
 * would have received at creation:
 *
 *   npm run thumbnails:backfill -- --dry-run
 *   npm run thumbnails:backfill
 *
 * A course with an uploaded `imageUrl` keeps that image; only `thumbnail` is
 * written, so nothing an author uploaded is overwritten.
 */
const main = async () => {
  const dryRun = process.argv.includes("--dry-run");

  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is not set");
  }

  await mongoose.connect(process.env.MONGO_URI);

  try {
    const courses = await CourseModel.find({
      $or: [
        { thumbnail: null },
        { thumbnail: "" },
        { thumbnail: { $exists: false } },
      ],
    })
      .select("title imageUrl category")
      .lean();

    const withImage = courses.filter((course) => course.imageUrl);
    const generated = courses.length - withImage.length;

    console.log(
      `${courses.length} course(s) without a cover: ` +
        `${withImage.length} reuse an existing image, ` +
        `${generated} get one generated from the title`,
    );

    // A short sample is enough to recognise a bad run before writing anything.
    const samples = courses.slice(0, 5);
    samples.forEach((course) =>
      console.log(
        `  · ${course.title} — ${course.imageUrl ? "reuses its imageUrl" : "generated from title"}`,
      ),
    );
    if (courses.length > samples.length) {
      console.log(`  …and ${courses.length - samples.length} more`);
    }

    const categoryIds = [...new Set(courses.map((c) => String(c.category)).filter(Boolean))];
    const categories = categoryIds.length
      ? await CategoriesModel.find({ _id: { $in: categoryIds } })
          .select("name")
          .lean()
      : [];
    const categoryNames = new Map(
      categories.map((category) => [String(category._id), category.name]),
    );

    let written = 0;

    for (const course of courses) {
      const thumbnail =
        course.imageUrl ||
        buildCourseThumbnail({
          title: course.title,
          categoryName: categoryNames.get(String(course.category)) || "",
        });

      if (dryRun) continue;

      await CourseModel.updateOne(
        { _id: course._id },
        { $set: { thumbnail } },
      );
      written += 1;
    }

    console.log(
      dryRun
        ? "Dry run: nothing written."
        : `Backfilled ${written} course(s).`,
    );
  } finally {
    await mongoose.disconnect();
  }
};

main().catch((error) => {
  console.error(`Thumbnail backfill failed: ${error.message}`);
  process.exitCode = 1;
});
