import { handleShiftEnterInList } from "utils/trix_list_handler";

describe("trix_list_handler", () => {
  describe("handleShiftEnterInList", () => {
    test("should return false if editor is null", () => {
      const result = handleShiftEnterInList(null);
      expect(result).toBe(false);
    });

    test("should return false if editor is undefined", () => {
      const result = handleShiftEnterInList(undefined);
      expect(result).toBe(false);
    });

    test("should return false if not in a list", () => {
      const mockEditor = {
        attributeIsActive: jest.fn((attr) => false),
        insertLineBreak: jest.fn(),
      };

      const result = handleShiftEnterInList(mockEditor);
      expect(result).toBe(false);
      expect(mockEditor.insertLineBreak).not.toHaveBeenCalled();
    });

    test("should handle Shift+Enter in bulleted list", () => {
      const mockEditor = {
        attributeIsActive: jest.fn((attr) => attr === "bullet"),
        insertLineBreak: jest.fn(),
      };

      const result = handleShiftEnterInList(mockEditor);
      expect(result).toBe(true);
      expect(mockEditor.insertLineBreak).toHaveBeenCalled();
    });

    test("should handle Shift+Enter in numbered list", () => {
      const mockEditor = {
        attributeIsActive: jest.fn((attr) => attr === "number"),
        insertLineBreak: jest.fn(),
      };

      const result = handleShiftEnterInList(mockEditor);
      expect(result).toBe(true);
      expect(mockEditor.insertLineBreak).toHaveBeenCalled();
    });

    test("should handle errors gracefully", () => {
      const mockEditor = {
        attributeIsActive: jest.fn(() => {
          throw new Error("Test error");
        }),
        insertLineBreak: jest.fn(),
      };

      const consoleSpy = jest.spyOn(console, "error").mockImplementation();
      const result = handleShiftEnterInList(mockEditor);
      
      expect(result).toBe(false);
      expect(consoleSpy).toHaveBeenCalled();
      consoleSpy.mockRestore();
    });
  });
});

