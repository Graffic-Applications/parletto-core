import React, { useState } from "react";
import { organizationsService } from "../../lib/services/organizations";
import { FormField, Button, ErrorMessage } from "../ui";

interface OrganizationNewFormProps {
  onSuccess?: () => void;
  onCancel?: () => void;
  showCloseButton?: boolean;
  onClose?: () => void;
}

export const OrganizationNewForm: React.FC<OrganizationNewFormProps> = ({
  onSuccess,
  onCancel,
  showCloseButton = false,
  onClose,
}) => {
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors([]);
    setSubmitting(true);

    try {
      const response = await organizationsService.create({ name: name.trim() });

      if (response.success) {
        // Reload the page to reflect the new organization
        if (onSuccess) {
          onSuccess();
        } else {
          window.location.reload();
        }
      }
    } catch (err: unknown) {
      const maybeErr = err as {
        response?: { data?: unknown };
        message?: string;
      };
      const errorData = maybeErr.response?.data || maybeErr;
      if (errorData && typeof errorData === "object" && "errors" in errorData) {
        setErrors(
          Array.isArray((errorData as { errors: unknown }).errors)
            ? (errorData as { errors: string[] }).errors
            : [String((errorData as { errors: unknown }).errors)]
        );
      } else {
        setErrors([
          maybeErr.message ||
            "Failed to create organization. Please try again.",
        ]);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold text-gray-900">
          Create New Organization
        </h3>
        {showCloseButton && (
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 text-2xl font-bold"
          >
            &times;
          </button>
        )}
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <FormField
          label="Organization Name"
          labelHtmlFor="name"
          type="text"
          id="name"
          name="organization[name]"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          placeholder="Enter organization name"
        />
        <p className="text-xs text-gray-500 mt-1">
          A URL-friendly slug will be generated automatically
        </p>

        <ErrorMessage errors={errors} variant="toast" />

        <div className="flex gap-3 pt-4">
          <Button type="submit" disabled={submitting} className="flex-1">
            {submitting ? "Creating..." : "Create Organization"}
          </Button>
          {onCancel && (
            <Button
              type="button"
              onClick={onCancel}
              variant="outline"
              className="flex-1"
            >
              Cancel
            </Button>
          )}
        </div>
      </form>
    </div>
  );
};
