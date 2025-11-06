import { Controller } from "@hotwired/stimulus";

export default class extends Controller {
  static targets = ["content"];

  connect() {
    if (!this.hasContentTarget) return;

    // For rich text editor, we need to handle it differently
    if (this.contentTarget.tagName === "TRIX-EDITOR") {
      // Add input event listener for auto-resize
      this.contentTarget.addEventListener(
        "trix-change",
        this.resize.bind(this)
      );
      this.contentTarget.addEventListener(
        "trix-initialize",
        this.resize.bind(this)
      );

      // Initial resize
      setTimeout(() => this.resize(), 100);
    } else {
      // Fallback for regular textarea
      this.contentTarget.addEventListener("input", this.resize.bind(this));
      this.contentTarget.addEventListener("paste", () => {
        setTimeout(() => this.resize(), 10);
      });

      // Initial resize
      this.resize();
    }
  }

  resize() {
    if (!this.hasContentTarget) return;

    const element = this.contentTarget;
    // The form element is the controller's element itself
    const form = this.element;

    // Reset height to auto to get the correct scrollHeight
    element.style.height = "auto";

    // Calculate the new height based on content
    const scrollHeight = element.scrollHeight;
    const minHeight = 40; // min-h-10 equivalent (2.5rem = 40px)
    const maxHeight = 128; // max-h-32 equivalent (8rem = 128px)

    // Set the height, constrained by min and max
    const newHeight = Math.max(minHeight, Math.min(scrollHeight, maxHeight));
    element.style.height = `${newHeight}px`;

    // Adjust form container to expand upward
    const heightDifference =
      newHeight -
      (element.style.height === "auto"
        ? minHeight
        : parseInt(element.style.height) || minHeight);

    if (heightDifference !== 0) {
      // Adjust the form's transform to expand upward
      const currentTransform = form.style.transform || "";
      const translateY = currentTransform.match(/translateY\(([^)]+)\)/);
      const currentTranslateY = translateY ? parseFloat(translateY[1]) : 0;

      // Calculate new translateY to expand upward
      const newTranslateY = currentTranslateY - heightDifference;
      form.style.transform = `translateY(${newTranslateY}px)`;
    }
  }
}

