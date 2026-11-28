const StudyPackService = require("../services/StudyPackService");
const catchAsync = require("../utils/catchAsync");
const ResponseHandler = require("../utils/ResponseHandler");

const CreateStudyPack = catchAsync(async (req, res) => {
  const studyPack = await StudyPackService.buildStudyPack(req.validated.body);

  return ResponseHandler.success(
    res,
    "Study pack generated successfully",
    studyPack,
  );
});

module.exports = {
  CreateStudyPack,
};
