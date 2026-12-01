import { FastifyRequest } from "fastify";
import { Op } from "sequelize";
import { LedgerCategory } from "../../db/models/ledger/ledger-category.model";
import { success, error } from "../../shared/http/response";
import { HttpStatus } from "../../shared/http/status";
import { getPagination, getPaginationMeta } from "../../shared/utils/pagination";
import { toTitleCase, slugify } from "../../shared/utils/text";

const ATTRS = ["id", "name", "slug", "is_active", "is_delete", "createdAt"];

export const inactiveCategoryMessage = (name: string) =>
  `Category "${name}" already exists but is inactive. Please ask the admin to activate it.`;

/**
 * List categories.
 * - active_only=true (ledger entry select): only active & non-deleted. Overrides everything else.
 * - status=active | inactive: non-deleted with that state.
 * - status=deleted: only soft-deleted ones (admin can restore them with the switch).
 * - no status: non-deleted only, unless include_deleted=true → everything.
 */
export async function listLedgerCategories(req: FastifyRequest) {
  try {
    const { search, page, limit, active_only, include_deleted, status } = req.query as {
      search?: string; page?: number; limit?: number; active_only?: boolean; include_deleted?: boolean;
      status?: "active" | "inactive" | "deleted";
    };

    const where: any = {};
    if (active_only) {
      where.is_delete = false;
      where.is_active = true;
    } else if (status === "active") {
      where.is_delete = false;
      where.is_active = true;
    } else if (status === "inactive") {
      where.is_delete = false;
      where.is_active = false;
    } else if (status === "deleted") {
      where.is_delete = true;
    } else if (!include_deleted) {
      where.is_delete = false;
    }
    if (search?.trim()) where.name = { [Op.like]: `%${search.trim()}%` };

    if (page && limit) {
      const { offset, limit: take } = getPagination({ page, limit });
      const { count, rows } = await LedgerCategory.findAndCountAll({
        where,
        attributes: ATTRS,
        order: [["id", "DESC"]],
        offset,
        limit: take,
      });
      return {
        ...success("Ledger categories fetched", rows),
        pagination: getPaginationMeta(count, { page, limit }),
      };
    }

    const rows = await LedgerCategory.findAll({
      where,
      attributes: ATTRS,
      order: [["name", "ASC"]],
      ...(limit ? { limit } : {}), // no page → full list (used by selects, searched on frontend)
    });
    return success("Ledger categories fetched", rows);
  } catch (err: any) {
    return error(HttpStatus.INTERNAL_SERVER_ERROR, "Failed to fetch ledger categories");
  }
}

/** Live (non-deleted) category holding this slug, optionally excluding one id. */
function findLiveBySlug(slug: string, excludeId?: number) {
  const where: any = { slug, is_delete: false };
  if (excludeId) where.id = { [Op.ne]: excludeId };
  return LedgerCategory.findOne({ where });
}

function conflictError(existing: LedgerCategory) {
  return error(
    HttpStatus.CONFLICT,
    existing.is_active ? `Category "${existing.name}" already exists` : inactiveCategoryMessage(existing.name)
  );
}

export async function createLedgerCategory(req: FastifyRequest) {
  try {
    const { name: rawName } = req.body as { name: string };
    const name = toTitleCase(rawName);
    const slug = slugify(name);
    if (!slug) return error(HttpStatus.BAD_REQUEST, "Category name must contain letters or numbers");

    // Deleted categories don't block the name — a brand-new category is created.
    const existing = await findLiveBySlug(slug);
    if (existing) return conflictError(existing);

    const category = await LedgerCategory.create({ name, slug, is_active: true, is_delete: false });
    return success("Ledger category created", pick(category), HttpStatus.CREATED);
  } catch (err: any) {
    return error(HttpStatus.INTERNAL_SERVER_ERROR, "Failed to create ledger category");
  }
}

/**
 * Update name / is_active, or the delete switch (is_delete=true → soft delete).
 * Deletion is one-way: a deleted category can't be restored or edited.
 * (Its name can be created again as a brand-new category.)
 */
export async function updateLedgerCategory(req: FastifyRequest) {
  try {
    const { id } = req.params as { id: number };
    const { name: rawName, is_active, is_delete } = req.body as { name?: string; is_active?: boolean; is_delete?: boolean };

    const category = await LedgerCategory.findByPk(id);
    if (!category) return error(HttpStatus.NOT_FOUND, "Ledger category not found");

    if (category.is_delete) {
      return error(HttpStatus.BAD_REQUEST, "Deleted category cannot be restored or edited. Create a new category instead.");
    }

    if (is_delete === true) {
      await category.update({ is_delete: true, is_active: false });
      return success("Ledger category deleted", pick(category));
    }

    const updates: any = {};
    if (rawName !== undefined) {
      const name = toTitleCase(rawName);
      const slug = slugify(name);
      if (!slug) return error(HttpStatus.BAD_REQUEST, "Category name must contain letters or numbers");
      updates.name = name;
      updates.slug = slug;
    }

    if (updates.slug && updates.slug !== category.slug) {
      const dup = await findLiveBySlug(updates.slug, id);
      if (dup) return conflictError(dup);
    }

    if (is_active !== undefined) updates.is_active = is_active;

    await category.update(updates);
    return success("Ledger category updated", pick(category));
  } catch (err: any) {
    return error(HttpStatus.INTERNAL_SERVER_ERROR, "Failed to update ledger category");
  }
}

/** Soft delete — existing ledger entries keep showing the category name. */
export async function deleteLedgerCategory(req: FastifyRequest) {
  try {
    const { id } = req.params as { id: number };
    const category = await LedgerCategory.findOne({ where: { id, is_delete: false } });
    if (!category) return error(HttpStatus.NOT_FOUND, "Ledger category not found");

    await category.update({ is_delete: true, is_active: false });
    return success("Ledger category deleted");
  } catch (err: any) {
    return error(HttpStatus.INTERNAL_SERVER_ERROR, "Failed to delete ledger category");
  }
}

function pick(c: LedgerCategory) {
  return { id: c.id, name: c.name, slug: c.slug, is_active: c.is_active, is_delete: c.is_delete };
}
