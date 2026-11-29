const SkillTreeService = require("../services/SkillTreeService");
const catchAsync = require("../utils/catchAsync");
const ResponseHandler = require("../utils/ResponseHandler");

const GetSkillTree = catchAsync(async (req, res) => {
  const tree = await SkillTreeService.getSkillTree();

  return ResponseHandler.success(res, "Skill tree fetched successfully", tree);
});

module.exports = { GetSkillTree };
