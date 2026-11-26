const PlatformService = require("../services/PlatformService");
const catchAsync = require("../utils/catchAsync");
const ResponseHandler = require("../utils/ResponseHandler");

const GetStats = catchAsync(async (_req, res) => {
  const stats = await PlatformService.getPlatformStats();
  return ResponseHandler.success(res, "Platform stats fetched successfully", stats);
});

const GetTools = catchAsync(async (req, res) => {
  const tools = await PlatformService.getTools(req.query.category);
  return ResponseHandler.success(res, "Tools fetched successfully", tools);
});

const GetTool = catchAsync(async (req, res) => {
  const tool = await PlatformService.getToolById(req.params.toolId);
  return ResponseHandler.success(res, "Tool fetched successfully", tool);
});

const GetLearnerSummary = catchAsync(async (req, res) => {
  const summary = await PlatformService.getLearnerSummary(req.user.id);
  return ResponseHandler.success(res, "Learner summary fetched successfully", summary);
});

const ToggleSprintTask = catchAsync(async (req, res) => {
  const result = await PlatformService.toggleSprintTask(
    req.user.id,
    req.validated.body.index,
  );
  return ResponseHandler.success(res, "Sprint task updated", result);
});

const SubscribeNewsletter = catchAsync(async (req, res) => {
  const result = await PlatformService.subscribeToNewsletter(
    req.validated.body.email,
    req.validated.body.source,
  );
  return ResponseHandler.success(res, "Subscribed successfully", result, 201);
});

module.exports = {
  GetStats,
  GetTools,
  GetTool,
  GetLearnerSummary,
  ToggleSprintTask,
  SubscribeNewsletter,
};
