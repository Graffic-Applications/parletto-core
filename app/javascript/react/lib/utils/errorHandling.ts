import { toast } from "sonner";
import { ApiError } from "../api";

/**
 * Extract error message(s) from various error formats
 * Supports ApiError, standard Error, and unknown error types
 */
export function extractErrorMessage(
  error: unknown,
  defaultMessage: string = "An error occurred"
): string {
  // Handle ApiError instances
  if (error instanceof ApiError) {
    if (error.errors) {
      if (Array.isArray(error.errors)) {
        return error.errors.join(", ");
      }
      return String(error.errors);
    }
    return error.message || defaultMessage;
  }

  // Handle standard Error instances
  if (error instanceof Error) {
    return error.message || defaultMessage;
  }

  // Handle objects with error-like properties
  if (error && typeof error === "object") {
    const errorObj = error as Record<string, unknown>;
    
    // Check for errors array/string
    if (errorObj.errors) {
      if (Array.isArray(errorObj.errors)) {
        return (errorObj.errors as string[]).join(", ");
      }
      return String(errorObj.errors);
    }
    
    // Check for error string
    if (errorObj.error) {
      return String(errorObj.error);
    }
    
    // Check for message property
    if (errorObj.message) {
      return String(errorObj.message);
    }
    
    // Check for data.errors (nested structure)
    if (errorObj.data && typeof errorObj.data === "object") {
      const data = errorObj.data as Record<string, unknown>;
      if (data.errors) {
        if (Array.isArray(data.errors)) {
          return (data.errors as string[]).join(", ");
        }
        return String(data.errors);
      }
      if (data.error) {
        return String(data.error);
      }
    }
  }

  return defaultMessage;
}

/**
 * Handle API errors consistently with toast notifications
 * Replaces alert() calls with user-friendly toast messages
 */
export function handleApiError(
  error: unknown,
  defaultMessage: string = "An error occurred. Please try again."
): void {
  const message = extractErrorMessage(error, defaultMessage);
  toast.error(message);
}

/**
 * Extract error messages as an array
 * Useful for form validation where multiple errors need to be displayed
 */
export function extractErrorMessages(
  error: unknown,
  defaultMessage: string = "An error occurred"
): string[] {
  // Handle ApiError instances
  if (error instanceof ApiError) {
    if (error.errors) {
      if (Array.isArray(error.errors)) {
        return error.errors.length > 0 ? error.errors : [defaultMessage];
      }
      return [String(error.errors)];
    }
    return [error.message || defaultMessage];
  }

  // Handle standard Error instances
  if (error instanceof Error) {
    return [error.message || defaultMessage];
  }

  // Handle objects with error-like properties
  if (error && typeof error === "object") {
    const errorObj = error as Record<string, unknown>;
    
    // Check for errors array
    if (errorObj.errors) {
      if (Array.isArray(errorObj.errors)) {
        return errorObj.errors.length > 0
          ? (errorObj.errors as string[])
          : [defaultMessage];
      }
      return [String(errorObj.errors)];
    }
    
    // Check for error string
    if (errorObj.error) {
      return [String(errorObj.error)];
    }
    
    // Check for message property
    if (errorObj.message) {
      return [String(errorObj.message)];
    }
    
    // Check for data.errors (nested structure)
    if (errorObj.data && typeof errorObj.data === "object") {
      const data = errorObj.data as Record<string, unknown>;
      if (data.errors) {
        if (Array.isArray(data.errors)) {
          return data.errors.length > 0
            ? (data.errors as string[])
            : [defaultMessage];
        }
        return [String(data.errors)];
      }
      if (data.error) {
        return [String(data.error)];
      }
    }
  }

  return [defaultMessage];
}

