const VideoRecommendationService = require("../services/VideoRecommendationService");
const catchAsync = require("../utils/catchAsync");
const ResponseHandler = require("../utils/ResponseHandler");

const GetRecommendedVideos = catchAsync(async (req, res) => {
  const { topic, course, tags } = req.validated.query;

  const result = await VideoRecommendationService.getRecommendedVideos({
    course,
    topic,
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
