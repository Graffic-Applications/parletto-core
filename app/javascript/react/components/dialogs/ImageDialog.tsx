import React from "react";
import { Dialog, DialogContent } from "../ui/dialog";

interface ImageDialogProps {
  imageUrl: string | null;
  // The attachment link (an app URL), which opens outside the app too; the
  // image itself is on the assets CDN, which only the app can read
  downloadUrl?: string | null;
  onClose: () => void;
}

export const ImageDialog: React.FC<ImageDialogProps> = ({
  imageUrl,
  downloadUrl,
  onClose,
}) => {
  if (!imageUrl) return null;

  // The content fills the viewport so the overlay is never reachable; any
  // click that lands on the empty area around the image closes the dialog.
  const closeOnBackdropClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) onClose();
  };

  return (
    <Dialog open={!!imageUrl} onOpenChange={onClose}>
      <DialogContent
        showClose={false}
        className="inset-0 translate-x-0 translate-y-0 w-full h-full max-w-none overflow-hidden p-0 border-none bg-transparent shadow-none sm:rounded-none"
        onClick={closeOnBackdropClick}
      >
        <div className="fixed top-4 right-4 z-20 flex items-center gap-3">
          <a
            href={downloadUrl || imageUrl}
            download
            className="text-white hover:text-gray-300 transition-colors flex items-center justify-center w-10 h-10 rounded-full bg-black/50 hover:bg-black/70 backdrop-blur-sm cursor-pointer"
            aria-label="Download image"
            onClick={(e) => e.stopPropagation()}
          >
            <svg
              className="w-5 h-5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
              />
            </svg>
          </a>
          <button
            onClick={onClose}
            className="text-white hover:text-gray-300 transition-colors flex items-center justify-center w-10 h-10 rounded-full bg-black/50 hover:bg-black/70 backdrop-blur-sm"
            aria-label="Close"
          >
            <svg
              className="w-5 h-5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>
        <div
          className="w-full h-full flex items-center justify-center p-4"
          data-image-dialog-backdrop
          onClick={closeOnBackdropClick}
        >
          <div className="relative bg-white rounded-lg overflow-hidden max-w-[90vw] max-h-[90vh] flex items-center justify-center p-4">
            <img
              src={imageUrl}
              alt=""
              className="max-w-full max-h-[85vh] object-contain rounded"
              style={{ display: "block" }}
            />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
