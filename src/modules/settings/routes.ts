import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { getSettings, updateLogo, resetLogo } from "./service";
import { HttpStatus } from "../../shared/http/status";
import { serverError } from "../../shared/http/response";
import { authenticate } from "../../plugins/auth.plugin";
import { requireAdmin } from "../../plugins/permission.plugin";

const handler = (fn: (req: FastifyRequest) => Promise<any>) => async (req: FastifyRequest, res: FastifyReply) => {
  try {
    const result = await fn(req);
    res.status(result?.success?.code || result?.error?.code || HttpStatus.OK).send(result);
  } catch (error) {
    console.log("Error:- ", error);
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).send(serverError(error));
  }
};

export const settingsRoutes: FastifyPluginAsync = async (app) => {
  // Public — the login page needs the logo before anyone is signed in.
  app.get("/", handler(getSettings));

  // Admin only
  app.post("/logo", { preHandler: [authenticate, requireAdmin] }, handler(updateLogo));
  app.delete("/logo", { preHandler: [authenticate, requireAdmin] }, handler(resetLogo));
};
