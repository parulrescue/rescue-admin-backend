import { Table, Column, Model, DataType } from "sequelize-typescript";

/**
 * Key/value app settings shared by the admin backend and the user backend
 * (both connect to the same database). Defined identically in both projects.
 */
@Table({ tableName: "app_settings", timestamps: true })
export class AppSetting extends Model {
  @Column({ type: DataType.STRING(100), primaryKey: true })
  declare setting_key: string;

  @Column({ type: DataType.TEXT, allowNull: true })
  declare setting_value: string | null;
}
