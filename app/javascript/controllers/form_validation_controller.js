import { Controller } from "@hotwired/stimulus";

/**
 * Form validation controller that:
 * - Tracks unsaved changes in forms
 * - Warns users before leaving if they have unsaved changes
 * - Can be used to mark forms as saved
 * - Shows toast notification on successful save
 */
export default class extends Controller {
  static values = {
    backUrl: String,
    saveMessage: { type: String, default: "Changes saved successfully" },
  };

  connect() {
    this.hasUnsavedChanges = false;

    // Find the form element (controller might be on form or parent container)
    const form =
      this.element.tagName === "FORM"
        ? this.element
        : this.element.querySelector("form") || this.element.closest("form");

    if (form) {
      this.formElement = form;

      // Capture original form data immediately
      this.originalFormData = this.getFormData();

      // Also update after a frame to catch any values that populate after connect()
      // This is especially important with Turbo where form fields might populate after connect()
      requestAnimationFrame(() => {
        this.originalFormData = this.getFormData();
      });

      // Track form changes - listen to all input types including textareas
      form.addEventListener("input", this.handleInput.bind(this));
      form.addEventListener("change", this.handleInput.bind(this));
      form.addEventListener("paste", this.handleInput.bind(this));

      // Also listen directly on textareas and inputs for better coverage
      const textareas = form.querySelectorAll("textarea");
      const inputs = form.querySelectorAll(
        "input[type='text'], input[type='email'], input[type='number']"
      );

      textareas.forEach((textarea) => {
        textarea.addEventListener("input", this.handleInput.bind(this));
        textarea.addEventListener("change", this.handleInput.bind(this));
        textarea.addEventListener("paste", this.handleInput.bind(this));
      });

      inputs.forEach((input) => {
        input.addEventListener("input", this.handleInput.bind(this));
        input.addEventListener("change", this.handleInput.bind(this));
      });

      // Mark as saved when form is submitted
      form.addEventListener("submit", this.handleSubmit.bind(this));

      // Listen for successful Turbo form submissions
      form.addEventListener(
        "turbo:submit-end",
        this.handleSubmitEnd.bind(this)
      );
    } else {
      // If no form found, initialize with empty data
      this.originalFormData = {};
    }

    // Warn before leaving page (always set up, even if no form)
    window.addEventListener("beforeunload", this.handleBeforeUnload.bind(this));
  }

  disconnect() {
    window.removeEventListener(
      "beforeunload",
      this.handleBeforeUnload.bind(this)
    );
  }

  handleInput() {
    const currentFormData = this.getFormData();
    this.hasUnsavedChanges = !this.isFormDataEqual(
      this.originalFormData,
      currentFormData
    );
  }

  handleSubmit() {
    // Mark as saved when form is submitted
    this.hasUnsavedChanges = false;
  }

  handleSubmitEnd(event) {
    // Check if the submission was successful
    // Turbo returns success=true for both successful renders and redirects
    if (event.detail.success) {
      const status = event.detail.fetchResponse?.status;

      if (status >= 200 && status < 400) {
        this.markAsSaved();
      }
    }
  }

  handleBeforeUnload(event) {
    if (this.hasUnsavedChanges) {
      event.preventDefault();
      event.returnValue =
        "You have unsaved changes. Are you sure you want to leave?";
      return event.returnValue;
    }
  }

  getFormData() {
    // If controller is on a form, use it directly; otherwise find the form
    const form =
      this.element.tagName === "FORM"
        ? this.element
        : this.element.querySelector("form") || this.element.closest("form");
    if (!form) {
      return {};
    }
    const formData = new FormData(form);
    const data = {};
    for (const [key, value] of formData.entries()) {
      // Normalize values: convert to string and trim for comparison
      // This handles empty strings, null, undefined consistently
      data[key] = value != null ? String(value) : "";
    }
    return data;
  }

  isFormDataEqual(data1, data2) {
    const keys1 = Object.keys(data1);
    const keys2 = Object.keys(data2);

    if (keys1.length !== keys2.length) {
      return false;
    }

    for (const key of keys1) {
      // Normalize both values for comparison (handle null/undefined/empty string)
      const val1 = data1[key] != null ? String(data1[key]) : "";
      const val2 = data2[key] != null ? String(data2[key]) : "";

      if (val1 !== val2) {
        return false;
      }
    }

    return true;
  }

  markAsSaved() {
    this.hasUnsavedChanges = false;
    this.originalFormData = this.getFormData();
  }

  goBack(event) {
    // Prevent default if it's a click event
    if (event) {
      event.preventDefault();
    }

    // Find the form's controller to check for unsaved changes
    let formController = null;
    const form = document.querySelector(
      "form[data-controller*='form-validation']"
    );
    if (form) {
      const application = this.application;
      formController = application.getControllerForElementAndIdentifier(
        form,
        "form-validation"
      );
    }

    // Check for unsaved changes (from form controller if found)
    const hasUnsavedChanges = formController
      ? formController.hasUnsavedChanges
      : false;

    if (hasUnsavedChanges) {
      const confirmed = window.confirm(
        "You have unsaved changes. Are you sure you want to leave?"
      );
      if (!confirmed) {
        return;
      }
    }

    // Navigate using Turbo if available, otherwise use window.location
    if (this.hasBackUrlValue) {
      if (window.Turbo) {
        window.Turbo.visit(this.backUrlValue);
      } else {
        window.location.href = this.backUrlValue;
      }
    } else {
      window.history.back();
    }
  }
}
