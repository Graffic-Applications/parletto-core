import * as React from "react";
import { Input, InputProps } from "./Input";
import { cn } from "../../lib/utils/cn";

export interface FormFieldProps extends InputProps {
  label: string;
  labelHtmlFor?: string;
  error?: string | string[];
  description?: string;
  required?: boolean;
}

const FormField = React.forwardRef<HTMLInputElement, FormFieldProps>(
  (
    {
      label,
      labelHtmlFor,
      error,
      description,
      required,
      className,
      id,
      ...props
    },
    ref
  ) => {
    const inputId = id || labelHtmlFor;
    const errorMessage = Array.isArray(error) ? error[0] : error;

    return (
      <div>
        <label
          htmlFor={inputId}
          className="block text-sm font-medium text-gray-700 mb-2"
        >
          {label}
          {required && <span className="text-red-500 ml-1">*</span>}
        </label>
        <Input
          id={inputId}
          ref={ref}
          className={cn(
            errorMessage && "border-red-300 focus-visible:ring-red-500",
            className
          )}
          aria-invalid={errorMessage ? "true" : "false"}
          aria-describedby={errorMessage ? `${inputId}-error` : undefined}
          {...props}
        />
        {description && (
          <p className="text-xs text-gray-500 mt-1">{description}</p>
        )}
        {errorMessage && (
          <p
            id={`${inputId}-error`}
            className="mt-2 text-sm text-red-600"
            role="alert"
          >
            {errorMessage}
          </p>
        )}
      </div>
    );
  }
);
FormField.displayName = "FormField";

export { FormField };

