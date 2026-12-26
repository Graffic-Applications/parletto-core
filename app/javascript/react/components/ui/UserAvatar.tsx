import React, { useState } from "react";

const SIZES = {
  sm: "w-6 h-6 text-xs",
  md: "w-8 h-8 text-sm",
};

/**
 * A person's round photo, or their initial on plum when they have none or
 * it fails to load. Decorative: the name is always beside it.
 */
export const UserAvatar: React.FC<{
  name: string;
  photoUrl?: string | null;
  size?: keyof typeof SIZES;
}> = ({ name, photoUrl, size = "md" }) => {
  const [failed, setFailed] = useState(false);
  return (
    <div
      className={`${SIZES[size]} rounded-full bg-parletto-plum flex items-center justify-center text-off-white font-semibold overflow-hidden shrink-0`}
      aria-hidden="true"
      data-testid="user-avatar"
    >
      {photoUrl && !failed ? (
        <img
          src={photoUrl}
          alt=""
          className="w-full h-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <span>{name.charAt(0).toUpperCase() || "U"}</span>
      )}
    </div>
  );
};
