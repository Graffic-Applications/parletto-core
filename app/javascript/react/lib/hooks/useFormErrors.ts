import { useState, useCallback } from "react";

export const useFormErrors = (defaultError?: string) => {
  const [errors, setErrors] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const extractErrors = useCallback(
    (errorData: unknown): string[] => {
      if (!errorData || typeof errorData !== "object") {
        return defaultError ? [defaultError] : [];
      }

      const data = errorData as Record<string, unknown>;
      if (data.errors) {
        return Array.isArray(data.errors) ? data.errors : [String(data.errors)];
      }
      if (data.error) {
        return [String(data.error)];
      }

      return defaultError ? [defaultError] : [];
    },
    [defaultError]
  );

  const handleError = useCallback(
    async (response: Response): Promise<string[]> => {
      const contentType = response.headers.get("content-type");
      const isJson = contentType?.includes("application/json");

      if (isJson) {
        try {
          const data = await response.json();
          const errorMessages = extractErrors(data);
          setErrors(errorMessages);
          return errorMessages;
        } catch {
          // If JSON parsing fails, use default error
        }
      }

      const errorMessages = defaultError ? [defaultError] : [];
      setErrors(errorMessages);
      return errorMessages;
    },
    [extractErrors, defaultError]
  );

  return {
    errors,
    setErrors,
    submitting,
    setSubmitting,
    extractErrors,
    handleError,
  };
};
