import React from "react";

interface UploadProgressProps {
  isVisible: boolean;
  progress: number;
  position?: { bottom: number; left: number } | null;
}

export const UploadProgress: React.FC<UploadProgressProps> = ({
  isVisible,
  progress,
  position,
}) => {
  if (!isVisible || !position) return null;

  const clamped = Math.min(100, Math.max(0, progress));

  return (
    <div
      style={{
        position: "fixed",
        bottom: `${position.bottom}px`,
        left: `${position.left}px`,
        zIndex: 10000,
      }}
      className="bg-white border border-gray-200 rounded-lg shadow-lg p-4 min-w-[300px]"
      data-testid="trix-upload-progress"
    >
      <div className="flex items-center gap-3 mb-3">
        <div className="animate-spin rounded-full h-4 w-4 border-2 border-parletto-plum border-t-transparent" />
        <span className="text-sm font-medium text-gray-700">Processing...</span>
      </div>
      <div className="w-full bg-gray-200 rounded-full h-2">
        <div
          className="bg-parletto-plum h-2 rounded-full transition-all duration-300"
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
};
