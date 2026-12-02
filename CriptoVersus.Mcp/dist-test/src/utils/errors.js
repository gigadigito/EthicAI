export class AppError extends Error {
    statusCode;
    constructor(message, statusCode = 500) {
        super(message);
        this.statusCode = statusCode;
        this.name = new.target.name;
    }
}
export class ConfigurationError extends AppError {
    constructor(message) {
        super(message, 500);
    }
}
export class ValidationError extends AppError {
    constructor(message) {
        super(message, 400);
    }
}
export class UnauthorizedError extends AppError {
    constructor(message = "Unauthorized.") {
        super(message, 401);
    }
}
export class ForbiddenError extends AppError {
    constructor(message = "Forbidden.") {
        super(message, 403);
    }
}
export class NotFoundError extends AppError {
    constructor(message = "Not found.") {
        super(message, 404);
    }
}
export class HttpError extends AppError {
    constructor(statusCode, message) {
        super(message, statusCode);
    }
}
export class RateLimitError extends AppError {
    retryAfterSeconds;
    constructor(message = "Too many requests.", retryAfterSeconds = 60) {
        super(message, 429);
        this.retryAfterSeconds = retryAfterSeconds;
    }
}
export class QuotaExceededError extends AppError {
    retryAfterSeconds;
    constructor(message = "Daily tool quota exceeded.", retryAfterSeconds = 60) {
        super(message, 429);
        this.retryAfterSeconds = retryAfterSeconds;
    }
}
export function getRetryAfterSeconds(error) {
    if (error instanceof RateLimitError || error instanceof QuotaExceededError) {
        return Math.max(1, Math.ceil(error.retryAfterSeconds));
    }
    return undefined;
}
export class EndpointUnavailableError extends AppError {
    constructor(message) {
        super(message, 404);
    }
}
export class UpstreamServiceError extends AppError {
    constructor(message) {
        super(message, 502);
    }
}
export function getPublicErrorMessage(error) {
    if (error instanceof AppError) {
        return error.message;
    }
    return "Unexpected server error.";
}
export function getStatusCode(error) {
    if (error instanceof AppError) {
        return error.statusCode;
    }
    return 500;
}
export function formatToolErrorResult(error) {
    return {
        content: [
            {
                type: "text",
                text: getPublicErrorMessage(error)
            }
        ],
        isError: true
    };
}
export function toToolJsonResult(payload) {
    return {
        content: [
            {
                type: "text",
                text: JSON.stringify(payload, null, 2)
            }
        ],
        structuredContent: payload
    };
}
