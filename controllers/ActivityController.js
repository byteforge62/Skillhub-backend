const ActivityService = require("../services/ActivityService");
const catchAsync = require("../utils/catchAsync");
const ResponseHandler = require("../utils/ResponseHandler");

const ActivityByUserId = catchAsync(async (req, res) => {
  const { userId } = req.params;
  const activities = await ActivityService.getActivitiesByUserId(
    userId,
    req.user.id,
    req.user.role,
  );
  return ResponseHandler.success(res, "Activities fetched successfully", activities, 200);
});

const ActivityFeed = catchAsync(async (req, res) => {
  const activities = await ActivityService.getActivityFeed({
    limit: req.query.limit,
  });

  return ResponseHandler.success(res, "Activity feed fetched successfully", activities);
});

module.exports = { ActivityByUserId, ActivityFeed };
