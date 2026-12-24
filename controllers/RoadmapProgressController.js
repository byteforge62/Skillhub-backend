const RoadmapProgressService = require("../services/RoadmapProgressService");
const catchAsync = require("../utils/catchAsync");
const ResponseHandler = require("../utils/ResponseHandler");

const GetRoadmapProgress = catchAsync(async (req, res) => {
  const result = await RoadmapProgressService.getProgress(
    req.user.id,
    req.validated.params.slug,
  );

  return ResponseHandler.success(
    res,
    "Roadmap progress fetched successfully",
    result,
  );
});

const SaveRoadmapProgress = catchAsync(async (req, res) => {
  const result = await RoadmapProgressService.saveProgress(
    req.user.id,
    req.validated.params.slug,
    req.validated.body.stepIds,
  );

  return ResponseHandler.success(
    res,
    "Roadmap progress saved successfully",
    result,
  );
});

module.exports = {
  GetRoadmapProgress,
  SaveRoadmapProgress,
};
