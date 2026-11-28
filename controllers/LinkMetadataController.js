const LinkMetadataService = require("../services/LinkMetadataService");
const catchAsync = require("../utils/catchAsync");
const ResponseHandler = require("../utils/ResponseHandler");

const GetLinkMetadata = catchAsync(async (req, res) => {
  const metadata = await LinkMetadataService.getLinkMetadata(
    req.validated.body.url,
  );

  return ResponseHandler.success(
    res,
    "Link metadata fetched successfully",
    metadata,
  );
});

module.exports = {
  GetLinkMetadata,
};
