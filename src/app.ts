import Fastify from "fastify";
import { randomUUID } from "crypto";

// plugins
import { requestIdPlugin } from "./plugins/requestId.plugin";
import { errorPlugin } from "./plugins/error.plugin";
import { dbPlugin } from "./plugins/db.plugin";
import { requestLoggerPlugin } from "./plugins/request-logger";
import { clientInfoPlugin } from "./plugins/client-info.plugin";

// fastify plugins
import fastifyCors from "@fastify/cors";
import fastifyMultipart from "@fastify/multipart";
import fastifyRateLimit from "@fastify/rate-limit";
import fastifyHelmet from "@fastify/helmet";

// modules
import { authRoutes } from "./modules/auth/routes";
import { userRoutes } from "./modules/user/routes";
import { subAdminRoutes } from "./modules/sub-admin/routes";
// role routes removed — permissions assigned directly to sub-admins
import { rescueRoutes } from "./modules/rescue/routes";
import { animalRoutes } from "./modules/animal/routes";
import { toAddressRoutes } from "./modules/to-address/routes";
import { ledgerRoutes } from "./modules/ledger/routes";
import { ledgerCategoryRoutes } from "./modules/ledger-category/routes";
import { dashboardRoutes } from "./modules/dashboard/routes";
import { logExportRoutes } from "./modules/log-export/routes";
import { fileRoutes } from "./modules/file/routes";
import { settingsRoutes } from "./modules/settings/routes";

// logger + env
import { createFileLogger } from "./logger/pino";
import env_config from "./config/environments";

// db
import { closeDb, initDb } from "./db";

declare module "fastify" {
    interface FastifyReply {
        responseData?: unknown;
    }
    interface FastifyRequest {
        adminId?: number;
        adminRole?: "admin" | "sub_admin";
        sessionId?: number;
    }
}

export async function buildApp() {
    const { logger, files } = createFileLogger({
        baseDir: env_config?.logging?.dir,
        level: "info",
    });

    await initDb();

    const app = Fastify({
        logger,
        trustProxy: true,
        genReqId: () => randomUUID(),
        disableRequestLogging: true,
    });

    // CORS — open to all origins
    app.register(fastifyCors, {
        origin: "*",
    });

    // Helmet — security headers
    app.register(fastifyHelmet, {
        contentSecurityPolicy: false,
        crossOriginResourcePolicy: { policy: "cross-origin" },
    });

    // Multipart — file uploads
    app.register(fastifyMultipart, {
        limits: {
            fileSize: 100 * 1024 * 1024, // 100MB (for video uploads)
            files: 10,
        },
    });

    // Rate limiting — 100 req/min per IP
    app.register(fastifyRateLimit, {
        max: 500,
        timeWindow: "1 minute",
    });


    // File serving — manually joins the requested path onto public/ and streams
    // the raw file, instead of relying on @fastify/static's own not-found handling.
    app.register(fileRoutes);

    // Logging + client info
    app.register(clientInfoPlugin);
    app.register(requestLoggerPlugin);

    // Graceful shutdown
    const shutdown = async () => {
        try {
            await app.close();
        } finally {
            try {
                files.close();
            } catch { }
            try {
                await closeDb();
            } catch { }
        }
    };

    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);

    // Core plugins
    app.register(requestIdPlugin);
    app.register(dbPlugin);
    app.register(errorPlugin);

    // Health check
    app.get("/", async (_request, reply) => {
        return reply.send({ status: "ok", message: "Animal Rescue API is running" });
    });

    // API routes — /api/v1 prefix
    app.register(authRoutes, { prefix: "/api/v1/auth" });
    app.register(userRoutes, { prefix: "/api/v1/users" });
    app.register(subAdminRoutes, { prefix: "/api/v1/sub-admins" });
    // role routes removed — permissions assigned directly to sub-admins
    app.register(rescueRoutes, { prefix: "/api/v1/rescues" });
    app.register(animalRoutes, { prefix: "/api/v1/animals" });
    app.register(toAddressRoutes, { prefix: "/api/v1/to-addresses" });
    app.register(ledgerRoutes, { prefix: "/api/v1/ledger" });
    app.register(ledgerCategoryRoutes, { prefix: "/api/v1/ledger-categories" });
    app.register(dashboardRoutes, { prefix: "/api/v1/dashboard" });
    app.register(settingsRoutes, { prefix: "/api/v1/settings" });
    app.register(logExportRoutes, { prefix: "/api/logs" });

    // Keep-alive ping every 15 seconds to prevent Render cold starts
    // setInterval(() => {
    //     (async () => {
    //         try {
    //             const res = await fetch("https://rescue-admin-backend.onrender.com/");
    //             console.log(res.status, 'Ping');
    //         } catch (error) {
    //             console.log(error);
    //         }
    //     })()
    // }, 15000);

    return app;
}
