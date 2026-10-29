import React, { createContext, useContext, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { CustomEmoji } from "../types";
import { customEmojisService } from "../lib/services/customEmojis";
import { CustomEmojiMap } from "../lib/utils/customEmoji";

/**
 * The organization's custom emoji (PCORE-239), for showing :name: in
 * messages and reactions and for the "Custom" group of the emoji pickers.
 * Loaded once per organization; the Emoji settings page invalidates it after
 * adding or deleting one.
 */
interface CustomEmojiContextType {
  emojis: CustomEmoji[];
  // Image URL by name
  byName: CustomEmojiMap;
}

const CustomEmojiContext = createContext<CustomEmojiContextType | undefined>(
  undefined
);

export const customEmojisQueryKey = (organizationId: number | string) => [
  "customEmojis",
  String(organizationId),
];

const EMPTY: CustomEmojiContextType = { emojis: [], byName: new Map() };

export const CustomEmojiProvider: React.FC<{
  organizationId: number | string;
  children: React.ReactNode;
}> = ({ organizationId, children }) => {
  const { data } = useQuery({
    queryKey: customEmojisQueryKey(organizationId),
    queryFn: () => customEmojisService.list(),
    enabled: !!organizationId,
    staleTime: 5 * 60 * 1000,
  });

  const value = useMemo(() => {
    const emojis = (data?.custom_emojis ?? []).filter((emoji) => emoji.url);
    return {
      emojis,
      byName: new Map(emojis.map((emoji) => [emoji.name, emoji.url as string])),
    };
  }, [data]);

  return (
    <CustomEmojiContext.Provider value={value}>
      {children}
    </CustomEmojiContext.Provider>
  );
};

// No custom emoji outside the organization layout
export const useCustomEmoji = () => useContext(CustomEmojiContext) ?? EMPTY;
