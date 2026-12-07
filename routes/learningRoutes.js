const route = require("express").Router();

const VideoRecommendationController = require("../controllers/VideoRecommendationController");
const validate = require("../middleware/validate");
const { videoQuerySchema } = require("../validations/video.validation");

// Public: videos are metadata only and are cached server-side, so a signed-out
// learner previewing a lesson can still load the shelf.
route.get(
  "/learning/videos",
  validate(videoQuerySchema),
  VideoRecommendationController.GetRecommendedVideos,
);

module.exports = route;
