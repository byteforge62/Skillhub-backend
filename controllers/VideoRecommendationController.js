const VideoRecommendationService = require("../services/VideoRecommendationService");
const catchAsync = require("../utils/catchAsync");
const ResponseHandler = require("../utils/ResponseHandler");

const GetRecommendedVideos = catchAsync(async (req, res) => {
  const { topic, course, section, category, tags } = req.validated.query;

  const result = await VideoRecommendationService.getRecommendedVideos({
    course,
    section,
    topic,
    category,
    tags,
  });

  return ResponseHandler.success(
    res,
    "Recommended videos fetched successfully",
    result,
  );
});

module.exports = {
  GetRecommendedVideos,
};
