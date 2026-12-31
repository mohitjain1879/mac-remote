import Constants from "expo-constants";

import { offerShare, parseShareLink } from "@/lib/sharedFiles";

/**
 * Runs for every link that opens the app. Files shared from another app arrive as a
 * "mac-remote-share" link (see plugins/receive-shared-files.js): they are handed to the
 * main screen, which sends them to the Mac, and the app opens there.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    const shared = parseShareLink(path, Constants.expoConfig?.android?.package);
    if (!shared) return path;
    offerShare(shared.id, shared.files);
    return "/";
  } catch {
    return "/";
  }
}
