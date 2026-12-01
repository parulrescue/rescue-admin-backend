import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { listLedgerEntries, getLedgerSummary, createLedgerEntry, updateLedgerEntry, deleteLedgerEntry } from "./service";
import { validate } from "../../shared/http/validate";
import { HttpStatus } from "../../shared/http/status";
import { serverError } from "../../shared/http/response";
import { authenticate } from "../../plugins/auth.plugin";
import { requirePermission } from "../../plugins/permission.plugin";

const ListQuerySchema = z.object({
  page: z.string().default("1").transform(Number),
  limit: z.string().default("20").transform(Number),
  type: z.enum(["credit", "debit"]).optional(),
  search: z.string().optional(),
  category_id: z.string().regex(/^\d+$/).transform(Number).optional(),
  date_from: z.string().optional(),
  date_to: z.string().optional(),
});

const CreateLedgerSchema = z.object({
  type: z.enum(["credit", "debit"]),
  amount: z.number().positive("Amount must be positive"),
  category_id: z.number().int().positive("Category is required"),
  entry_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
  description: z.string().optional().nullable(),
  reference_id: z.string().max(100).optional().nullable(),
});

const UpdateLedgerSchema = z.object({
  type: z.enum(["credit", "debit"]).optional(),
  amount: z.number().positive().optional(),
  category_id: z.number().int().positive().optional(),
  entry_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD").optional(),
  description: z.string().optional().nullable(),
  reference_id: z.string().max(100).optional().nullable(),
});

const IdParamSchema = z.object({
  id: z.string().regex(/^\d+$/).transform(Number),
});

const listLedgerEntriesHandler = async (req: FastifyRequest, res: FastifyReply) => {
  try {
    const result = await listLedgerEntries(req);
    res.status(result?.success?.code || result?.error?.code || HttpStatus.OK).send(result);
  } catch (error) {
    console.log("Error:- ", error);
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).send(serverError(error));
  }
};

const getLedgerSummaryHandler = async (req: FastifyRequest, res: FastifyReply) => {
  try {
    const result = await getLedgerSummary(req);
    res.status(result?.success?.code || result?.error?.code || HttpStatus.OK).send(result);
  } catch (error) {
    console.log("Error:- ", error);
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).send(serverError(error));
  }
};

const createLedgerEntryHandler = async (req: FastifyRequest, res: FastifyReply) => {
  try {
    const result = await createLedgerEntry(req);
    res.status(result?.success?.code || result?.error?.code || HttpStatus.OK).send(result);
  } catch (error) {
    console.log("Error:- ", error);
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).send(serverError(error));
  }
};

const updateLedgerEntryHandler = async (req: FastifyRequest, res: FastifyReply) => {
  try {
    const result = await updateLedgerEntry(req);
    res.status(result?.success?.code || result?.error?.code || HttpStatus.OK).send(result);
  } catch (error) {
    console.log("Error:- ", error);
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).send(serverError(error));
  }
};

const deleteLedgerEntryHandler = async (req: FastifyRequest, res: FastifyReply) => {
  try {
    const result = await deleteLedgerEntry(req);
    res.status(result?.success?.code || result?.error?.code || HttpStatus.OK).send(result);
  } catch (error) {
    console.log("Error:- ", error);
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).send(serverError(error));
  }
};

export const ledgerRoutes: FastifyPluginAsync = async (app) => {
  app.get("/", { preHandler: [authenticate, requirePermission("ledger_view"), validate(ListQuerySchema, "query")] }, listLedgerEntriesHandler);
  app.get("/summary", { preHandler: [authenticate, requirePermission("ledger_view"), validate(ListQuerySchema.partial(), "query")] }, getLedgerSummaryHandler);
  app.post("/", { preHandler: [authenticate, requirePermission("ledger_create")] }, createLedgerEntryHandler);
  app.put("/:id", { preHandler: [authenticate, requirePermission("ledger_update"), validate(IdParamSchema, "params")] }, updateLedgerEntryHandler);
  app.delete("/:id", { preHandler: [authenticate, requirePermission("ledger_delete"), validate(IdParamSchema, "params")] }, deleteLedgerEntryHandler);
};
