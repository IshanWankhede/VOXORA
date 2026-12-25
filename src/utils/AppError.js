'use strict';

class AppError extends Error {
  /**
   * @param {string} code
   * @param {number} status
   * @param {string} safeMessage
   * @param {unknown[]} [details]
   */
  constructor(code, status, safeMessage, details = []) {
    super(safeMessage);
    this.name = 'AppError';
    this.code = code;
    this.status = status;
    this.safeMessage = safeMessage;
    this.details = Array.isArray(details) ? details : [details];
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

module.exports = AppError;
