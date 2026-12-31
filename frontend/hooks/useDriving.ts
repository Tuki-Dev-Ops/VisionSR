"use client";

import { useQuery } from "@tanstack/react-query";
import { getDrive, getDrives, getFeeds, getServices, getSlam } from "@/lib/driving/api";

/* Recorded drives never change, so once fetched they are kept. */

export function useDrives() {
  return useQuery({
    queryKey: ["drives"],
    queryFn: ({ signal }) => getDrives(signal),
    staleTime: Infinity,
  });
}

export function useDrive(id: string) {
  return useQuery({
    queryKey: ["drive", id],
    queryFn: ({ signal }) => getDrive(id, signal),
    staleTime: Infinity,
  });
}

/** The first request for a drive runs SLAM on the server, which takes some seconds. */
export function useSlam(id: string, enabled: boolean) {
  return useQuery({
    queryKey: ["slam", id],
    queryFn: ({ signal }) => getSlam(id, signal),
    staleTime: Infinity,
    enabled,
  });
}

export function useFeeds(id: string) {
  return useQuery({
    queryKey: ["feeds", id],
    queryFn: ({ signal }) => getFeeds(id, signal),
    refetchInterval: 60_000,
    staleTime: 60_000,
  });
}

/** Keys are read when the server starts, so one answer per visit is enough. */
export function useServices() {
  return useQuery({
    queryKey: ["services"],
    queryFn: ({ signal }) => getServices(signal),
    staleTime: Infinity,
  });
}
