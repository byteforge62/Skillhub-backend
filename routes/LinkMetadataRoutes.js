const route = require("express").Router();

const LinkMetadataController = require("../controllers/LinkMetadataController");
const authMiddleware = require("../middleware/authMiddleware");
const rateLimiter = require("../middleware/rateLimiter");
const validate = require("../middleware/validate");
const {
  linkMetadataSchema,
} = require("../validations/linkMetadata.validation");

route.post(
  "/links/metadata",
  authMiddleware.verifyToken,
  rateLimiter.linkMetadataLimiter,
  validate(linkMetadataSchema),
  LinkMetadataController.GetLinkMetadata,
);

module.exports = route;
