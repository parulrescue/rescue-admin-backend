import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { listLedgerCategories, createLedgerCategory, updateLedgerCategory, deleteLedgerCategory } from "./service";
import { validate } from "../../shared/http/validate";
import { HttpStatus } from "../../shared/http/status";
import { serverError } from "../../shared/http/response";
import { authenticate } from "../../plugins/auth.plugin";
import { requirePermission } from "../../plugins/permission.plugin";

const ListQuerySchema = z.object({
  search: z.string().optional(),
  page: z.string().regex(/^\d+$/).transform(Number).optional(),
  limit: z.string().regex(/^\d+$/).transform(Number).optional(),
  active_only: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  include_deleted: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  status: z.enum(["active", "inactive", "deleted"]).optional(),
});

const IdParamSchema = z.object({
  id: z.string().regex(/^\d+$/).transform(Number),
});

const NameSchema = z.string().trim().min(1, "Name is required").max(100);

const CreateSchema = z.object({ name: NameSchema });

const UpdateSchema = z.object({
  name: NameSchema.optional(),
  is_active: z.boolean().optional(),
  is_delete: z.literal(true, { errorMap: () => ({ message: "Deleted category cannot be restored" }) }).optional(),
});

const handler = (fn: (req: FastifyRequest) => Promise<any>) => async (req: FastifyRequest, res: FastifyReply) => {
  try {
    const result = await fn(req);
    res.status(result?.success?.code || result?.error?.code || HttpStatus.OK).send(result);
  } catch (error) {
    console.log("Error:- ", error);
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).send(serverError(error));
  }
};

// Categories are part of the ledger module, so they reuse the ledger permissions.
export const ledgerCategoryRoutes: FastifyPluginAsync = async (app) => {
  app.get("/", { preHandler: [authenticate, requirePermission("ledger_view"), validate(ListQuerySchema, "query")] }, handler(listLedgerCategories));
  app.post("/", { preHandler: [authenticate, requirePermission("ledger_create"), validate(CreateSchema)] }, handler(createLedgerCategory));
  app.put("/:id", { preHandler: [authenticate, requirePermission("ledger_update"), validate(IdParamSchema, "params"), validate(UpdateSchema)] }, handler(updateLedgerCategory));
  app.delete("/:id", { preHandler: [authenticate, requirePermission("ledger_delete"), validate(IdParamSchema, "params")] }, handler(deleteLedgerCategory));
};
