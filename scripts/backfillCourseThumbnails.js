require("dotenv").config();

const mongoose = require("mongoose");

const CourseModel = require("../models/CoursesModel");
const CategoriesModel = require("../models/CategoriesModel");
const {
  buildCourseThumbnail,
  isGeneratedThumbnail,
} = require("../utils/courseThumbnail");
const { findUnsplashCover } = require("../services/UnsplashService");

/**
 * Gives every course without a real cover the cover it would get today:
 *
 *   npm run thumbnails:backfill -- --dry-run
 *   npm run thumbnails:backfill
 *
 * Missing covers and generated SVG covers are replaced. With
 * `UNSPLASH_ACCESS_KEY` set, the new cover is an Unsplash photo searched by
 * the course title; otherwise the SVG cover is regenerated. A course with an
 * uploaded `imageUrl` keeps that image.
 */
const main = async () => {
  const dryRun = process.argv.includes("--dry-run");
  const hasUnsplashKey = Boolean(String(process.env.UNSPLASH_ACCESS_KEY || "").trim());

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
        { thumbnail: /^data:image\/svg\+xml/i },
      ],
    })
      .select("title imageUrl category thumbnail")
      .lean();

    const withImage = courses.filter((course) => course.imageUrl);
    const needsCover = courses.length - withImage.length;

    console.log(
      `${courses.length} course(s) without a real cover: ` +
        `${withImage.length} reuse an existing image, ` +
        `${needsCover} get ${hasUnsplashKey ? "an Unsplash photo by title" : "a generated cover (set UNSPLASH_ACCESS_KEY for Unsplash photos)"}`,
    );

    // A short sample is enough to recognise a bad run before writing anything.
    const samples = courses.slice(0, 5);
    samples.forEach((course) =>
      console.log(
        `  · ${course.title} — ${course.imageUrl ? "reuses its imageUrl" : hasUnsplashKey ? "Unsplash by title" : "generated from title"}`,
      ),
    );
    if (courses.length > samples.length) {
      console.log(`  …and ${courses.length - samples.length} more`);
    }

    if (dryRun) {
      console.log("Dry run: nothing written.");
      return;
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
        (await findUnsplashCover(course.title)) ||
        buildCourseThumbnail({
          title: course.title,
          categoryName: categoryNames.get(String(course.category)) || "",
        });

      // Leave an unchanged generated cover alone so a second run writes nothing.
      if (thumbnail === course.thumbnail) continue;

      await CourseModel.updateOne(
        { _id: course._id },
        { $set: { thumbnail } },
      );
      written += 1;
    }

    console.log(`Backfilled ${written} course(s).`);
  } finally {
    await mongoose.disconnect();
  }
};

main().catch((error) => {
  console.error(`Thumbnail backfill failed: ${error.message}`);
  process.exitCode = 1;
});
