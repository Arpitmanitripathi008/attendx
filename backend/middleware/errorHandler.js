/**
 * Global Express error handler returning structured JSON responses.
 */
function errorHandler(err, _req, res, _next) {
  console.error('[AttendX Error]', err.message || err);

  const statusCode = err.statusCode || 500;
  res.status(statusCode).json({
    success: false,
    code: err.code || 'INTERNAL_ERROR',
    message:
      statusCode === 500
        ? 'An unexpected server error occurred. Please try again.'
        : err.message,
  });
}

module.exports = errorHandler;
