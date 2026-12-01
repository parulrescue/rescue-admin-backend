import { Table, Column, Model, DataType, HasMany } from "sequelize-typescript";
import { Ledger } from "./ledger.model";

// slug is unique only among non-deleted rows (enforced in service), so a deleted
// category's name can be re-created as a new category.
@Table({ tableName: "ledger_categories", timestamps: true, indexes: [{ fields: ["slug"] }, { fields: ["is_delete", "is_active"] }] })
export class LedgerCategory extends Model {
  @Column({ type: DataType.INTEGER, autoIncrement: true, primaryKey: true })
  declare id: number;

  @Column({ type: DataType.STRING(100), allowNull: false })
  name!: string;

  @Column({ type: DataType.STRING(120), allowNull: false })
  slug!: string;

  @Column({ type: DataType.BOOLEAN, allowNull: false, defaultValue: true })
  is_active!: boolean;

  @Column({ type: DataType.BOOLEAN, allowNull: false, defaultValue: false })
  is_delete!: boolean;

  @HasMany(() => Ledger, { foreignKey: "category_id" })
  entries?: Ledger[];
}
