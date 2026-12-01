import { FastifyRequest } from "fastify";
import { Op } from "sequelize";
import { Ledger } from "../../db/models/ledger/ledger.model";
import { AdminUser } from "../../db/models/auth/admin-user.model";
import { LedgerCategory } from "../../db/models/ledger/ledger-category.model";
import { inactiveCategoryMessage } from "../ledger-category/service";
import { success, error } from "../../shared/http/response";
import { HttpStatus } from "../../shared/http/status";
import { getPagination, getPaginationMeta } from "../../shared/utils/pagination";
import { sequelize } from "../../db";
import { uploadMultipleFiles, UploadError, deleteFile } from "../../middleware/fileUpload";

function isMultipart(req: FastifyRequest): boolean {
  const ct = req.headers["content-type"] || "";
  return ct.toString().toLowerCase().includes("multipart/form-data");
}

function parseLedgerFields(fields: Record<string, string>) {
  const type = (fields.type || "").toLowerCase();
  if (type !== "credit" && type !== "debit") {
    throw new UploadError("Type must be 'credit' or 'debit'", 400);
  }
  //@ts-ignore
  const amount = parseFloat(fields.amount);
  if (!isFinite(amount) || amount <= 0) {
    throw new UploadError("Amount must be a positive number", 400);
  }
  const categoryId = Number(fields.category_id);
  if (!fields.category_id || !Number.isInteger(categoryId) || categoryId <= 0) {
    throw new UploadError("Category is required", 400);
  }
  const entryDate = (fields.entry_date || "").trim();
  if (!entryDate) throw new UploadError("Date is required", 400);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(entryDate) || isNaN(new Date(entryDate + "T00:00:00Z").getTime())) {
    throw new UploadError("Date must be a valid date (YYYY-MM-DD)", 400);
  }
  return {
    type: type as "credit" | "debit",
    amount,
    category_id: categoryId,
    entry_date: entryDate,
    description: fields.description || null,
    reference_id: fields.reference_id ? fields.reference_id.slice(0, 100) : null,
  };
}

/** Returns an error response if the category can't be used for a new/changed entry. */
async function checkCategory(categoryId: number) {
  const category = await LedgerCategory.findByPk(categoryId, { attributes: ["id", "name", "is_active", "is_delete"] });
  if (!category || category.is_delete) return error(HttpStatus.BAD_REQUEST, "Selected category does not exist");
  if (!category.is_active) return error(HttpStatus.BAD_REQUEST, inactiveCategoryMessage(category.name));
  return null;
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * Search across every column shown in the ledger list:
 * date, description, category, reference, type, amount.
 */
function buildSearchConditions(search: string) {
  const like = `%${escapeLike(search)}%`;
  const conditions: any[] = [
    { description: { [Op.like]: like } },
    { "$category.name$": { [Op.like]: like } },
    { reference_id: { [Op.like]: like } },
    { type: { [Op.like]: like } },
    // Date in the formats users usually type: 2026-12-01, 01/12/2026, 1/12/2026, 01-12-2026
    ...["%Y-%m-%d", "%d/%m/%Y", "%e/%c/%Y", "%d-%m-%Y"].map((fmt) =>
      sequelize.where(sequelize.fn("DATE_FORMAT", sequelize.col("Ledger.entry_date"), fmt), { [Op.like]: like })
    ),
  ];

  // Amount: allow "₹1,200", "1200", "1200.50"
  const amountText = search.replace(/[₹,\s]/g, "");
  if (/^\d+(\.\d*)?$/.test(amountText)) {
    conditions.push(
      sequelize.where(sequelize.cast(sequelize.col("Ledger.amount"), "CHAR"), { [Op.like]: `%${amountText}%` })
    );
  }
  return conditions;
}

/** Shared filters for the ledger list and its summary, so totals always match the list. */
function buildLedgerWhere(query: any) {
  const { type, search, category_id, date_from, date_to } = query || {};
  const where: any = {};
  if (type) where.type = type;
  if (search && String(search).trim()) where[Op.or] = buildSearchConditions(String(search).trim());
  if (category_id) where.category_id = category_id;
  if (date_from || date_to) {
    where.createdAt = {};
    if (date_from) where.createdAt[Op.gte] = new Date(date_from);
    if (date_to) where.createdAt[Op.lte] = new Date(date_to + "T23:59:59.999Z");
  }
  const isFiltered = !!(type || search || category_id || date_from || date_to);
  return { where, isFiltered };
}

export async function listLedgerEntries(req: FastifyRequest) {
  try {
    const { page, limit } = req.query as any;
    const { offset, limit: take } = getPagination({ page, limit });
    const { where } = buildLedgerWhere(req.query);

    const { count, rows } = await Ledger.findAndCountAll({
      where,
      include: [
        { model: AdminUser, as: "creator", attributes: ["id", "full_name"] },
        { model: LedgerCategory, as: "category", attributes: ["id", "name", "slug", "is_active", "is_delete"] },
      ],
      offset,
      limit: take,
      order: [["id", "DESC"]],
      raw: true,
      nest: true,
    });

    return {
      ...success("Ledger entries fetched", rows),
      pagination: getPaginationMeta(count, { page, limit }),
    };
  } catch (err: any) {
    console.error("listLedgerEntries error:", err?.message || err);
    return error(HttpStatus.INTERNAL_SERVER_ERROR, "Failed to fetch ledger entries");
  }
}

/** Totals for the same filters as the list (type, search, category_id, dates). */
export async function getLedgerSummary(req: FastifyRequest) {
  try {
    const { where, isFiltered } = buildLedgerWhere(req.query);

    const summary: any = await Ledger.findOne({
      where,
      // join only needed for search on category name; attributes [] keeps it out of SELECT
      include: [{ model: LedgerCategory, as: "category", attributes: [] }],
      attributes: [
        [sequelize.literal("COALESCE(SUM(CASE WHEN `Ledger`.`type` = 'credit' THEN `Ledger`.`amount` ELSE 0 END), 0)"), "total_credit"],
        [sequelize.literal("COALESCE(SUM(CASE WHEN `Ledger`.`type` = 'debit' THEN `Ledger`.`amount` ELSE 0 END), 0)"), "total_debit"],
        [sequelize.literal("COALESCE(SUM(CASE WHEN `Ledger`.`type` = 'credit' THEN `Ledger`.`amount` ELSE -`Ledger`.`amount` END), 0)"), "net_balance"],
        [sequelize.literal("COUNT(`Ledger`.`id`)"), "total_entries"],
      ],
      raw: true,
    });

    return success("Ledger summary fetched", {
      total_credit: parseFloat(summary?.total_credit || 0),
      total_debit: parseFloat(summary?.total_debit || 0),
      net_balance: parseFloat(summary?.net_balance || 0),
      total_entries: Number(summary?.total_entries || 0),
      is_filtered: isFiltered,
    });
  } catch (err: any) {
    return error(HttpStatus.INTERNAL_SERVER_ERROR, "Failed to fetch ledger summary");
  }
}

async function getCurrentBalance(): Promise<number> {
  const [result] = await sequelize.query(`
    SELECT COALESCE(SUM(CASE WHEN type = 'credit' THEN amount ELSE -amount END), 0) as balance
    FROM ledger
  `) as [any[], unknown];
  return parseFloat(result[0]?.balance || 0);
}

export async function createLedgerEntry(req: FastifyRequest) {
  try {
    let body: ReturnType<typeof parseLedgerFields>;
    let photoUrl: string | null = null;

    if (isMultipart(req)) {
      const { files, fields } = await uploadMultipleFiles(req, {
        subDir: "ledger",
        prefix: "ledger",
        allowedMimes: ["image/jpeg", "image/png", "image/webp"],
        maxSize: 5 * 1024 * 1024,
        maxFiles: 1,
      });
      body = parseLedgerFields(fields);
      if (files.length > 0 && files[0]) photoUrl = files[0].url;
    } else {
      const raw = req.body as any;
      body = parseLedgerFields({
        type: String(raw.type ?? ""),
        amount: String(raw.amount ?? ""),
        category_id: String(raw.category_id ?? ""),
        entry_date: String(raw.entry_date ?? ""),
        description: raw.description ?? "",
        reference_id: raw.reference_id ?? "",
      });
    }

    const categoryError = await checkCategory(body.category_id);
    if (categoryError) return categoryError;

    if (body.type === "debit") {
      const balance = await getCurrentBalance();
      if (body.amount > balance) {
        return error(HttpStatus.BAD_REQUEST, `Insufficient balance. Current balance is ${balance}, cannot debit ${body.amount}`);
      }
    }

    const entry = await Ledger.create({
      type: body.type,
      amount: body.amount,
      category_id: body.category_id,
      entry_date: body.entry_date,
      description: body.description,
      reference_id: body.reference_id,
      photo_url: photoUrl,
      created_by: req.adminId!,
    });

    return success("Ledger entry created", { id: entry.id }, 201);
  } catch (err: any) {
    if (err instanceof UploadError) return error(err.statusCode, err.message);
    return error(HttpStatus.INTERNAL_SERVER_ERROR, err?.message || "Failed to create ledger entry");
  }
}

export async function updateLedgerEntry(req: FastifyRequest) {
  try {
    const { id } = req.params as { id: number };
    const entry = await Ledger.findByPk(id);
    if (!entry) return error(404, "Ledger entry not found");

    let body: ReturnType<typeof parseLedgerFields>;
    let newPhotoUrl: string | null | undefined = undefined;
    let removePhoto = false;

    if (isMultipart(req)) {
      const { files, fields } = await uploadMultipleFiles(req, {
        subDir: "ledger",
        prefix: "ledger",
        allowedMimes: ["image/jpeg", "image/png", "image/webp"],
        maxSize: 5 * 1024 * 1024,
        maxFiles: 1,
      });
      body = parseLedgerFields(fields);
      if (files.length > 0 && files[0]) newPhotoUrl = files[0].url;
      else if (fields.remove_photo === "true") removePhoto = true;
    } else {
      const raw = req.body as any;
      body = parseLedgerFields({
        type: String(raw.type ?? ""),
        amount: String(raw.amount ?? ""),
        category_id: String(raw.category_id ?? ""),
        entry_date: String(raw.entry_date ?? ""),
        description: raw.description ?? "",
        reference_id: raw.reference_id ?? "",
      });
    }

    // Keeping the entry's current category is allowed even if it was deactivated since
    if (body.category_id !== entry.category_id) {
      const categoryError = await checkCategory(body.category_id);
      if (categoryError) return categoryError;
    }

    if (body.type === "debit") {
      const balance = await getCurrentBalance();
      const oldEffect = entry.type === "credit" ? -entry.amount : entry.amount;
      const balanceWithoutEntry = balance + oldEffect;
      if (body.amount > balanceWithoutEntry) {
        return error(HttpStatus.BAD_REQUEST, `Insufficient balance. Available balance is ${balanceWithoutEntry}, cannot debit ${body.amount}`);
      }
    }

    const updateData: any = {
      type: body.type,
      amount: body.amount,
      category_id: body.category_id,
      entry_date: body.entry_date,
      description: body.description,
      reference_id: body.reference_id,
    };
    if (newPhotoUrl !== undefined) {
      if (entry.photo_url) deleteFile(entry.photo_url);
      updateData.photo_url = newPhotoUrl;
    } else if (removePhoto) {
      if (entry.photo_url) deleteFile(entry.photo_url);
      updateData.photo_url = null;
    }

    await entry.update(updateData);
    return success("Ledger entry updated");
  } catch (err: any) {
    if (err instanceof UploadError) return error(err.statusCode, err.message);
    return error(HttpStatus.INTERNAL_SERVER_ERROR, err?.message || "Failed to update ledger entry");
  }
}

export async function deleteLedgerEntry(req: FastifyRequest) {
  try {
    const { id } = req.params as { id: number };
    const entry = await Ledger.findByPk(id);
    if (!entry) return error(404, "Ledger entry not found");

    if (entry.photo_url) deleteFile(entry.photo_url);
    await entry.destroy();
    return success("Ledger entry deleted");
  } catch (err: any) {
    return error(HttpStatus.INTERNAL_SERVER_ERROR, "Failed to delete ledger entry");
  }
}
