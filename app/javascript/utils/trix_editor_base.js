export class TrixEditorBase {
  constructor(controller) {
    this.controller = controller;
  }

  getEditor() {
    if (this.controller.hasEditorTarget) {
      return this.controller.editorTarget;
    } else {
      return this.controller.element.querySelector("trix-editor");
    }
  }
}
