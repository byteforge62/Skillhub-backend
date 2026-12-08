const LessonSourceService = require("../services/LessonSourceService");
const catchAsync = require("../utils/catchAsync");
const ResponseHandler = require("../utils/ResponseHandler");

const SearchSources = catchAsync(async (req, res) => {
  const result = await LessonSourceService.searchSources(req.validated.query.q);

  return ResponseHandler.success(res, "Sources fetched successfully", result);
});

const ReadSource = catchAsync(async (req, res) => {
  const draft = await LessonSourceService.readSource(req.validated.body.url);

  return ResponseHandler.success(res, "Source read successfully", draft);
});

module.exports = {
  SearchSources,
  ReadSource,
};
