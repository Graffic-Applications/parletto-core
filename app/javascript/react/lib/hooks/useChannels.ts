import { useQuery } from "@tanstack/react-query";
import { channelsService } from "../services/channels";
import { Channel } from "../../types";

export const useChannels = () => {
  return useQuery<Channel[]>({
    queryKey: ["channels"],
    queryFn: async () => {
      const response = await channelsService.list();
      return response.channels;
    },
  });
};

export const useDirectMessages = () => {
  return useQuery<Channel[]>({
    queryKey: ["directMessages"],
    queryFn: async () => {
      const response = await channelsService.directMessages();
      return response.channels;
    },
  });
};
