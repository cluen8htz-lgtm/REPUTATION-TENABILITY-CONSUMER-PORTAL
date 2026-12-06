import { trpc } from "@/providers/trpc";

/** Back office: pick the client whose file staff are working on (null clears it). Refreshes every query. */
export function useSelectClient() {
  const utils = trpc.useUtils();
  return trpc.office.setClient.useMutation({ onSuccess: async () => { await utils.invalidate(); } });
}
