const LinkHealthService = require("../services/LinkHealthService");
const catchAsync = require("../utils/catchAsync");
const ResponseHandler = require("../utils/ResponseHandler");

const GetLinkHealth = catchAsync(async (req, res) => {
  const summary = await LinkHealthService.getLinkHealthSummary();

  return ResponseHandler.success(
    res,
    "Link health summary fetched successfully",
    summary,
  );
});

const RunLinkHealthSweep = catchAsync(async (req, res) => {
  const { limit, force } = req.validated.body;
  const summary = await LinkHealthService.sweepResources({ limit, force });

  return ResponseHandler.success(
    res,
    "Link health sweep finished",
    summary,
  );
});

module.exports = {
  GetLinkHealth,
  RunLinkHealthSweep,
};
