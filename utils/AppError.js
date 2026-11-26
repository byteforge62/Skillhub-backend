// Errors we raise on purpose (bad input, missing ownership, invalid state).
// `isOperational` lets the handler log unexpected crashes with a stack trace
// while showing a clean message for the expected ones.
class AppError extends Error {
    constructor(message,statusCode){
        super(message);
        this.statusCode = statusCode;
        this.status = `${statusCode}`.startsWith("4") ? "fail" : "error";
        this.isOperational = true;

        Error.captureStackTrace(this,this.constructor);
    }
}

module.exports = AppError;