/**
 * service-router.ts — Proof of Service (workspace Stage 10) for the website. The app uses the same
 * functions through /api/mobile/service (see mobile-route.ts).
 */
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { authedQuery, createRouter } from "./middleware";
import { decodeUpload } from "./lib/blob";
import { uspsConfigured } from "./lib/usps";
import { checkTracking } from "./fcba/tracking";
import { ServiceInputSchema, ServiceUpdateSchema, addServiceEntry, attachLabelPhoto, attachServiceProof, listServiceRegister, removeLabelPhoto, removeServiceEntry, updateServiceEntry } from "./fcba/service";

const id = z.number().int().positive();

export const serviceRouter = createRouter({
  register: authedQuery.query(({ ctx }) => listServiceRegister(ctx.user.id)),
  add: authedQuery.input(ServiceInputSchema).mutation(({ ctx, input }) => addServiceEntry(ctx.user.id, input)),
  update: authedQuery.input(ServiceUpdateSchema.extend({ id })).mutation(({ ctx, input }) => {
    const { id: entryId, ...patch } = input;
    return updateServiceEntry(ctx.user.id, entryId, patch);
  }),
  remove: authedQuery.input(z.object({ id })).mutation(({ ctx, input }) => removeServiceEntry(ctx.user.id, input.id)),
  /** Ask USPS now instead of waiting for the hourly pass. */
  track: authedQuery.input(z.object({ id })).mutation(async ({ ctx, input }) => {
    if (!uspsConfigured()) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Automatic USPS tracking is not set up yet." });
    try {
      return await checkTracking(ctx.user.id, input.id);
    } catch (error) {
      throw new TRPCError({ code: "BAD_GATEWAY", message: error instanceof Error ? error.message : "USPS did not answer. Try again later." });
    }
  }),
  /** Photo of the certified-mail label: checked against the letter's number, then printed on the letter. */
  attachLabelPhoto: authedQuery
    .input(z.object({ id, contentBase64: z.string().min(1).max(21_000_000), contentType: z.string().max(180).optional() }))
    .mutation(({ ctx, input }) => {
      let bytes: Uint8Array;
      try {
        bytes = decodeUpload(input.contentBase64);
      } catch (error) {
        throw new TRPCError({ code: "PAYLOAD_TOO_LARGE", message: (error as Error).message });
      }
      return attachLabelPhoto(ctx.user.id, input.id, { bytes, contentType: input.contentType });
    }),
  removeLabelPhoto: authedQuery.input(z.object({ id })).mutation(({ ctx, input }) => removeLabelPhoto(ctx.user.id, input.id)),
  attachProof: authedQuery
    .input(z.object({
      id,
      kind: z.enum(["delivery", "receipt"]),
      name: z.string().min(1).max(240),
      contentBase64: z.string().min(1).max(21_000_000),
      contentType: z.string().max(180).optional(),
      docDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }))
    .mutation(({ ctx, input }) => {
      let bytes: Uint8Array;
      try {
        bytes = decodeUpload(input.contentBase64);
      } catch (error) {
        throw new TRPCError({ code: "PAYLOAD_TOO_LARGE", message: (error as Error).message });
      }
      return attachServiceProof(ctx.user.id, input.id, input.kind, { name: input.name, bytes, contentType: input.contentType, docDate: input.docDate });
    }),
});
