import * as React from "react";
import { cn } from "../../lib/utils/cn";

export interface ErrorMessageProps {
  errors: string | string[];
  variant?: "inline" | "toast";
  className?: string;
  showCount?: boolean;
}

export const ErrorMessage: React.FC<ErrorMessageProps> = ({
  errors,
  variant = "inline",
  className,
  showCount = false,
}) => {
  const errorArray = Array.isArray(errors) ? errors : [errors];
  const hasErrors = errorArray.length > 0 && errorArray[0] !== "";

  if (!hasErrors) return null;

  if (variant === "toast") {
    // For toast variant, return just the first error (toasts typically show one message)
    return (
      <div
        className={cn(
          "bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded text-sm",
          className
        )}
        role="alert"
      >
        {errorArray[0]}
      </div>
    );
  }

  // Inline variant with optional count
  return (
    <div
      className={cn(
        "bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded",
        className
      )}
      role="alert"
    >
      {showCount && errorArray.length > 1 && (
        <h3 className="font-semibold mb-2">
          {errorArray.length} error{errorArray.length !== 1 ? "s" : ""}{" "}
          prohibited this from being saved:
        </h3>
      )}
      {errorArray.length === 1 ? (
        <p className="text-sm">{errorArray[0]}</p>
      ) : (
        <ul className="list-disc list-inside">
          {errorArray.map((error, index) => (
            <li key={index} className="text-sm">
              {error}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

