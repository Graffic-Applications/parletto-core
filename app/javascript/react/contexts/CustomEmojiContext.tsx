import React, { createContext, useContext, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { CustomEmoji } from "../types";
import { customEmojisService } from "../lib/services/customEmojis";
import {
  CustomEmojiMap,
  StandardAliasMap,
  customEmojiLookups,
} from "../lib/utils/customEmoji";

/**
 * The organization's custom emoji, for showing :name: in
 * messages and reactions and for the "Custom" group of the emoji pickers.
 * Loaded once per organization; the Emoji settings page invalidates it after
 * adding or deleting one.
 */
interface CustomEmojiContextType {
  // The ones with an image
  emojis: CustomEmoji[];
  // Other names for a standard or custom emoji (":lgtm:" for 👍)
  aliases: CustomEmoji[];
  // Image URL by name, aliases of custom emoji included
  byName: CustomEmojiMap;
  // The emoji of an alias of a standard emoji, by name
  standardAliases: StandardAliasMap;
}

const CustomEmojiContext = createContext<CustomEmojiContextType | undefined>(
  undefined
);

export const customEmojisQueryKey = (organizationId: number | string) => [
  "customEmojis",
  String(organizationId),
];

const EMPTY: CustomEmojiContextType = {
  emojis: [],
  aliases: [],
  byName: new Map(),
  standardAliases: new Map(),
};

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
    const all = data?.custom_emojis ?? [];
    const { byName, standardAliases } = customEmojiLookups(all);
    return {
      emojis: all.filter((emoji) => emoji.url && !emoji.alias_for),
      // An alias of a custom emoji whose image is missing names nothing
      aliases: all.filter(
        (emoji) =>
          emoji.alias_for &&
          (byName.has(emoji.name) || standardAliases.has(emoji.name))
      ),
      byName,
      standardAliases,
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
