import React, { useState } from "react";
import { organizationsService } from "../../lib/services/organizations";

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
    } catch (err: any) {
      const errorData = err.response?.data || err;
      if (errorData?.errors) {
        setErrors(
          Array.isArray(errorData.errors)
            ? errorData.errors
            : [errorData.errors]
        );
      } else {
        setErrors([
          err.message || "Failed to create organization. Please try again.",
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
        {errors.length > 0 && (
          <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded mb-4">
            <h3 className="font-semibold mb-2">
              {errors.length} error{errors.length !== 1 ? "s" : ""} prohibited
              this organization from being saved:
            </h3>
            <ul className="list-disc list-inside">
              {errors.map((error, index) => (
                <li key={index}>{error}</li>
              ))}
            </ul>
          </div>
        )}

        <div>
          <label
            htmlFor="name"
            className="block text-sm font-medium text-gray-700 mb-2"
          >
            Organization Name
          </label>
          <input
            type="text"
            id="name"
            name="organization[name]"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            placeholder="Enter organization name"
            className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-transparent"
          />
          <p className="text-xs text-gray-500 mt-1">
            A URL-friendly slug will be generated automatically
          </p>
        </div>

        <div className="flex gap-3 pt-4">
          <button
            type="submit"
            disabled={submitting}
            className="flex-1 bg-teal-600 hover:bg-teal-700 text-white font-medium py-2 px-4 rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {submitting ? "Creating..." : "Create Organization"}
          </button>
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="flex-1 bg-gray-500 hover:bg-gray-600 text-white font-medium py-2 px-4 rounded-md transition-colors"
            >
              Cancel
            </button>
          )}
        </div>
      </form>
    </div>
  );
};


