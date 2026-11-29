const CourseModel = require("../models/CoursesModel");

/**
 * The prerequisite graph.
 *
 * There is no hand-maintained prerequisite column on courses, so the graph is
 * derived from what the catalogue actually knows: the shared tag between two
 * courses and their levels. Within one tag, a Beginner course comes before the
 * Intermediate one, which comes before the Advanced one. That is an honest
 * ordering of existing data rather than an invented curriculum.
 */

const LEVEL_ORDER = ["Beginner", "Intermediate", "Advanced"];

const levelRank = (level) => {
  const index = LEVEL_ORDER.indexOf(level);
  return index === -1 ? LEVEL_ORDER.length : index;
};

const getSkillTree = async () => {
  const courses = await CourseModel.find({ status: "published" })
    .select("title level tags duration imageUrl thumbnail category slug rating")
    .populate("category", "name")
    .lean();

  const nodes = courses.map((course) => ({
    id: String(course._id),
    title: course.title,
    level: course.level || "Beginner",
    category: course.category?.name || null,
    tags: (course.tags || []).slice(0, 4),
    duration: course.duration || null,
    thumbnail: course.thumbnail || course.imageUrl || null,
    rating: Number(course.rating) > 0 ? Number(course.rating) : null,
    url: `/courses/${course._id}`,
  }));

  const groups = new Map();

  courses.forEach((course) => {
    (course.tags || []).forEach((rawTag) => {
      const tag = String(rawTag).trim().toLowerCase();
      if (!tag) return;

      if (!groups.has(tag)) groups.set(tag, []);
      groups.get(tag).push(course);
    });
  });

  const edges = new Map();

  groups.forEach((tagged, tag) => {
    const ordered = [...tagged].sort(
      (left, right) =>
        levelRank(left.level) - levelRank(right.level) ||
        String(left.title).localeCompare(String(right.title)),
    );

    for (let index = 0; index < ordered.length - 1; index += 1) {
      const source = String(ordered[index]._id);
      const target = String(ordered[index + 1]._id);

      if (source === target) continue;

      const id = `${source}->${target}`;
      if (edges.has(id)) continue;

      edges.set(id, {
        id,
        source,
        target,
        label: tag,
        // Same-level pairs are siblings in a track rather than a hard
        // prerequisite; the UI draws those edges lighter.
        crossLevel: levelRank(ordered[index].level) !== levelRank(ordered[index + 1].level),
      });
    }
  });

  return {
    nodes,
    edges: Array.from(edges.values()),
    levels: LEVEL_ORDER,
    tags: Array.from(groups.keys()).sort(),
  };
};

module.exports = {
  LEVEL_ORDER,
  levelRank,
  getSkillTree,
};
