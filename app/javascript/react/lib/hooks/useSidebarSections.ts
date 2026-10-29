import { useCallback, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { channelsService } from "../services/channels";
import { sidebarSectionsService } from "../services/sidebarSections";
import { Channel, ChannelWithMembership, CustomSidebarSection } from "../../types";
import { useOrganization } from "../../contexts/OrganizationContext";

/**
 * The current user's own sidebar sections in the current organization
 * (PCORE-241), and what the sidebar does with them. Collapsing and filing a
 * channel show at once and are put back if the server refuses.
 */
export const useSidebarSections = () => {
  const queryClient = useQueryClient();
  const { currentOrganization } = useOrganization();
  const organizationId = currentOrganization?.id;
  const sectionsKey = useMemo(
    () => ["sidebarSections", organizationId],
    [organizationId]
  );

  const { data: sections = [] } = useQuery<CustomSidebarSection[]>({
    queryKey: sectionsKey,
    queryFn: async () => (await sidebarSectionsService.list()).sidebar_sections,
    enabled: !!organizationId,
  });

  const setSections = useCallback(
    (
      update: (list: CustomSidebarSection[]) => CustomSidebarSection[]
    ) => {
      void queryClient.cancelQueries({ queryKey: sectionsKey });
      queryClient.setQueryData<CustomSidebarSection[]>(sectionsKey, (list) =>
        update(list ?? [])
      );
    },
    [queryClient, sectionsKey]
  );

  const refetchSections = useCallback(
    () => queryClient.invalidateQueries({ queryKey: sectionsKey }),
    [queryClient, sectionsKey]
  );

  // Files a channel in the sidebar lists and the channel header's copy
  const setChannelPlacement = useCallback(
    (
      channelId: number,
      placement: { sidebar_section_id: number | null; starred: boolean }
    ) => {
      const place = (list: Channel[] | undefined) =>
        list?.map((channel) =>
          channel.id === channelId ? { ...channel, ...placement } : channel
        );
      for (const key of ["channels", "directMessages"]) {
        void queryClient.cancelQueries({ queryKey: [key, organizationId] });
        queryClient.setQueryData<Channel[]>([key, organizationId], place);
      }
      queryClient.setQueryData<{ channel: ChannelWithMembership }>(
        ["channel", channelId],
        (current) =>
          current && { ...current, channel: { ...current.channel, ...placement } }
      );
    },
    [queryClient, organizationId]
  );

  const findChannel = useCallback(
    (channelId: number) =>
      [
        ...(queryClient.getQueryData<Channel[]>(["channels", organizationId]) ?? []),
        ...(queryClient.getQueryData<Channel[]>(["directMessages", organizationId]) ?? []),
      ].find((channel) => channel.id === channelId),
    [queryClient, organizationId]
  );

  /** Lists the channel under the section, or back in its own list with null */
  const moveChannel = useCallback(
    async (channelId: number, sectionId: number | null) => {
      const channel = findChannel(channelId);
      const before = {
        sidebar_section_id: channel?.sidebar_section_id ?? null,
        starred: !!channel?.starred,
      };
      // A star and a section exclude each other
      setChannelPlacement(channelId, {
        sidebar_section_id: sectionId,
        starred: sectionId === null && before.starred,
      });
      try {
        const result = await channelsService.setSidebarSection(channelId, sectionId);
        setChannelPlacement(channelId, result);
        // Only the 5 most recent DMs outside sections are listed
        queryClient.invalidateQueries({
          queryKey: ["directMessages", organizationId],
        });
      } catch {
        setChannelPlacement(channelId, before);
        toast.error("Couldn't move it. Try again.");
      }
    },
    [findChannel, setChannelPlacement, queryClient, organizationId]
  );

  /** Creates a section at the end; resolves to it, or null on an error */
  const createSection = useCallback(
    async (name: string) => {
      try {
        const { sidebar_section } = await sidebarSectionsService.create(name);
        setSections((list) => [...list, sidebar_section]);
        return sidebar_section;
      } catch {
        toast.error("Couldn't create the section. Try again.");
        return null;
      }
    },
    [setSections]
  );

  const renameSection = useCallback(
    async (id: number, name: string) => {
      try {
        const { sidebar_section } = await sidebarSectionsService.update(id, { name });
        setSections((list) =>
          list.map((section) => (section.id === id ? sidebar_section : section))
        );
        return true;
      } catch {
        toast.error("Couldn't rename the section. Try again.");
        return false;
      }
    },
    [setSections]
  );

  const setCollapsed = useCallback(
    async (id: number, collapsed: boolean) => {
      const toggle = (value: boolean) =>
        setSections((list) =>
          list.map((section) =>
            section.id === id ? { ...section, collapsed: value } : section
          )
        );
      toggle(collapsed);
      try {
        await sidebarSectionsService.update(id, { collapsed });
      } catch {
        toggle(!collapsed);
        toast.error("Couldn't save that. Try again.");
      }
    },
    [setSections]
  );

  /** Moves the section to index among the user's sections */
  const reorderSection = useCallback(
    async (id: number, index: number) => {
      setSections((list) => {
        const moved = list.find((section) => section.id === id);
        if (!moved) return list;
        const rest = list.filter((section) => section.id !== id);
        rest.splice(index, 0, moved);
        return rest.map((section, position) => ({ ...section, position }));
      });
      try {
        await sidebarSectionsService.update(id, { position: index });
      } catch {
        toast.error("Couldn't move the section. Try again.");
      }
      refetchSections();
    },
    [setSections, refetchSections]
  );

  /** Deletes the section; its channels go back to Channels and Direct messages */
  const deleteSection = useCallback(
    async (id: number) => {
      try {
        await sidebarSectionsService.destroy(id);
      } catch {
        toast.error("Couldn't delete the section. Try again.");
        return;
      }
      setSections((list) => list.filter((section) => section.id !== id));
      for (const key of ["channels", "directMessages"]) {
        queryClient.setQueryData<Channel[]>([key, organizationId], (list) =>
          list?.map((channel) =>
            channel.sidebar_section_id === id
              ? { ...channel, sidebar_section_id: null }
              : channel
          )
        );
        queryClient.invalidateQueries({ queryKey: [key, organizationId] });
      }
    },
    [setSections, queryClient, organizationId]
  );

  return {
    sections,
    moveChannel,
    createSection,
    renameSection,
    setCollapsed,
    reorderSection,
    deleteSection,
  };
};
