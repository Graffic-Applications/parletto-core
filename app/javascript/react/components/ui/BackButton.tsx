import { ArrowLeft } from "lucide-react";

export default function BackButton({ onBack }: { onBack: () => void }) {
  return (
    <button
      onClick={onBack}
      className="md:hidden inline-flex items-center justify-center rounded p-1.5 text-gray-500 hover:text-parletto-plum hover:bg-gray-50 cursor-pointer transition-colors -ml-1 mr-1"
      aria-label="Back to channels"
    >
      <ArrowLeft className="w-5 h-5" />
    </button>
  );
}
