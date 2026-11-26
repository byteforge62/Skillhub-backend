const crypto = require("crypto");

// Six digits on purpose: users type these from an email. That's only safe
// because the code is short-lived, single-use and rate limited per route. Never
// raise the lifetime to make it "easier" without also tightening the limiter.
const generateOTP = () => {
    return Math.floor(100000 + Math.random() * 900000).toString();
}

const hashOTP = (otp) => {
    return crypto.createHash("sha256").update(otp).digest("hex");
};

const verifyOTP = (otp,hashedOTP) => {
    const hashedInput = hashOTP(otp);
    return hashedInput === hashedOTP;
};

module.exports = {
    generateOTP,
    hashOTP,
    verifyOTP
}