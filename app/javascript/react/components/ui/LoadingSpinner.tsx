import * as React from "react";
import { cn } from "../../lib/utils/cn";
import { Loader2 } from "lucide-react";

export interface LoadingSpinnerProps {
  className?: string;
  text?: string;
  size?: "sm" | "md" | "lg";
  fullScreen?: boolean;
}

const sizeClasses = {
  sm: "w-4 h-4",
  md: "w-6 h-6",
  lg: "w-8 h-8",
};

const textSizeClasses = {
  sm: "text-sm",
  md: "text-base",
  lg: "text-lg",
};

export const LoadingSpinner: React.FC<LoadingSpinnerProps> = ({
  className,
  text,
  size = "md",
  fullScreen = false,
}) => {
  const containerClasses = fullScreen
    ? "flex-1 flex items-center justify-center"
    : "flex items-center justify-center gap-2";

  return (
    <div className={cn(containerClasses, className)}>
      <Loader2
        className={cn(
          "animate-spin text-gray-600",
          sizeClasses[size],
          !text && className
        )}
      />
      {text && (
        <span className={cn("text-gray-600", textSizeClasses[size])}>
          {text}
        </span>
      )}
    </div>
  );
};

