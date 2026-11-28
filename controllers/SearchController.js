const SemanticSearchService = require("../services/SemanticSearchService");
const catchAsync = require("../utils/catchAsync");
const ResponseHandler = require("../utils/ResponseHandler");

const Search = catchAsync(async (req, res) => {
  const { q, type, limit } = req.validated.query;
  const results = await SemanticSearchService.search({ query: q, type, limit });

  return ResponseHandler.success(res, "Search completed", results);
});

module.exports = {
  Search,
};
