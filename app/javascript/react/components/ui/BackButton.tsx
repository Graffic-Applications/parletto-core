import { ArrowLeft } from "lucide-react";

export default function BackButton({ onBack }: { onBack: () => void }) {
  return (
    <button
      onClick={onBack}
      data-phone-back
      className="md:hidden inline-flex items-center justify-center rounded p-3 text-gray-500 hover:text-parletto-plum hover:bg-gray-50 cursor-pointer transition-colors -ml-2.5 -mr-0.5"
      aria-label="Back to channels"
    >
      <ArrowLeft className="w-5 h-5" />
    </button>
  );
}
