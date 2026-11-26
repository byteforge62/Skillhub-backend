// Wraps an async controller so a rejected promise reaches the central error
// handler. Without it a failed await leaves the request hanging until timeout.
const catchAsync = (fn) => {
    return (req,res,next) => {
        Promise.resolve(fn(req,res,next)).catch(next);
    }
}

module.exports = catchAsync;