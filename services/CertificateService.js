const CertificateModel = require("../models/CertificatesModel");

// Only the completion flow calls this. There is intentionally no reader-facing
// "create my certificate" endpoint — a learner must not be able to mint one.
const addCertificate = async (certificateData) => {
    return CertificateModel.create({
        userId: certificateData.userId,
        courseId: certificateData.courseId,
        certificateUrl: certificateData.certificateUrl,
    });
};

const getCertificatesByUserId = async (userId) => {
    const certificates = await CertificateModel.find({userId,});
    return certificates;
};

module.exports = {
    addCertificate,
    getCertificatesByUserId,
};