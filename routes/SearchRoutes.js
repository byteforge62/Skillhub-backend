const route = require("express").Router();

const SearchController = require("../controllers/SearchController");
const authMiddleware = require("../middleware/authMiddleware");
const validate = require("../middleware/validate");
const { searchQuerySchema } = require("../validations/search.validation");

// Search is a discovery surface: guests get results too, and only published
// courses are returned by the service.
route.get(
  "/search",
  authMiddleware.optionalAuth,
  validate(searchQuerySchema),
  SearchController.Search,
);

module.exports = route;
