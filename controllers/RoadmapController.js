const RoadmapService = require("../services/RoadmapService");
const catchAsync = require("../utils/catchAsync");
const ResponseHandler = require("../utils/ResponseHandler");

const ListExternalRoadmaps = catchAsync(async (req, res) => {
  const catalogue = await RoadmapService.listExternalRoadmaps();

  return ResponseHandler.success(
    res,
    "External roadmaps fetched successfully",
    catalogue,
  );
});

const ResolveRoadmap = catchAsync(async (req, res) => {
  const { q, courseId, slug } = req.validated.query;

  const result = await RoadmapService.resolveRoadmap({
    topic: q,
    courseId,
    slug,
  });

  return ResponseHandler.success(
    res,
    "Roadmap fetched successfully",
    result,
  );
});

module.exports = {
  ListExternalRoadmaps,
  ResolveRoadmap,
};
