import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export type DesignElementType = "placeholder" | "static_text" | "image";
export type ExportFormat = "png" | "jpeg" | "pdf";
export type ExportJobStatus = "pending" | "processing" | "completed" | "failed";
export type TextOverflowMode =
  | "shrink_to_fit"
  | "wrap"
  | "wrap_then_shrink"
  | "truncate"
  | "overflow";
export type TextHorizontalAlign = "left" | "center" | "right";
export type TextVerticalAlign = "top" | "middle" | "bottom";

export interface TextOverflowBehaviorConfig {
  mode: TextOverflowMode;
  min_font_size_px?: number;
  max_lines?: number;
}

export interface DesignElementStyles {
  fontFamily?: string;
  fontSizePx?: number;
  minFontSizePx?: number;
  maxLines?: number;
  fontWeight?: number | string;
  fontStyle?: "normal" | "italic";
  color?: string;
  lineHeight?: number;
  letterSpacing?: number;
  textAlign?: TextHorizontalAlign;
  verticalAlign?: TextVerticalAlign;
  overflowMode?: TextOverflowMode;
  overflow_behavior?: TextOverflowBehaviorConfig;
  opacity?: number;
  objectFit?: "contain" | "cover" | "fill";
  /** Original uploaded filename shown in the Layers panel; ignored by renderers. */
  assetFileName?: string;
}

/**
 * Better Auth managed user table.
 * Contains no `plan_tier` and no OAuth provider columns per Constitution Principle III.
 */
export const users = pgTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  passwordHash: text("password_hash"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/**
 * Better Auth managed sessions table.
 */
export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (table) => [index("sessions_user_id_idx").on(table.userId)],
);

/**
 * Better Auth managed accounts table (email/password credentials).
 */
export const accounts = pgTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at"),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [index("accounts_user_id_idx").on(table.userId)],
);

/**
 * Better Auth managed verification tokens (email verification & password reset).
 */
export const verifications = pgTable(
  "verifications",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [index("verifications_identifier_idx").on(table.identifier)],
);

/**
 * User-owned design documents.
 */
export const designs = pgTable(
  "designs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull().default("Untitled Design"),
    backgroundUrl: text("background_url").notNull(),
    canvasWidth: integer("canvas_width").notNull(),
    canvasHeight: integer("canvas_height").notNull(),
    thumbnailUrl: text("thumbnail_url"),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
    lastOpenedAt: timestamp("last_opened_at").notNull().defaultNow(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("designs_user_id_idx").on(table.userId)],
);

/**
 * Unified layer table for placeholders, static text, and image overlays.
 */
export const designElements = pgTable(
  "design_elements",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    designId: uuid("design_id")
      .notNull()
      .references(() => designs.id, { onDelete: "cascade" }),
    type: text("type").$type<DesignElementType>().notNull(),
    fieldKey: text("field_key"),
    content: text("content"),
    posX: real("pos_x").notNull(),
    posY: real("pos_y").notNull(),
    width: real("width").notNull(),
    height: real("height").notNull(),
    rotation: real("rotation").notNull().default(0),
    zIndex: integer("z_index").notNull().default(0),
    isLocked: boolean("is_locked").notNull().default(false),
    isVisible: boolean("is_visible").notNull().default(true),
    styles: jsonb("styles").$type<DesignElementStyles>().notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [index("design_elements_design_id_idx").on(table.designId)],
);

/**
 * User-uploaded custom fonts (.ttf or .woff2).
 */
export const customFonts = pgTable(
  "custom_fonts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    fileUrl: text("file_url").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("custom_fonts_user_id_idx").on(table.userId)],
);

/**
 * User-uploaded static image overlays.
 */
export const imageAssets = pgTable(
  "image_assets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    fileUrl: text("file_url").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("image_assets_user_id_idx").on(table.userId)],
);

/**
 * Asynchronous bulk export runs and their generated ZIP archives.
 * `archiveUrls` stores every part of a split export; `archiveUrl` mirrors the
 * first part for backwards compatibility.
 */
export const exportJobs = pgTable(
  "export_jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    designId: uuid("design_id")
      .notNull()
      .references(() => designs.id, { onDelete: "cascade" }),
    format: text("format").$type<ExportFormat>().notNull(),
    status: text("status").$type<ExportJobStatus>().notNull().default("pending"),
    processedCount: integer("processed_count").notNull().default(0),
    totalCount: integer("total_count").notNull().default(0),
    filenamePattern: text("filename_pattern")
      .notNull()
      .default("{recipient_name}"),
    archiveUrl: text("archive_url"),
    archiveUrls: jsonb("archive_urls").$type<string[]>(),
    errorMessage: text("error_message"),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("export_jobs_user_id_idx").on(table.userId),
    index("export_jobs_design_id_idx").on(table.designId),
  ],
);

export const schema = {
  users,
  sessions,
  accounts,
  verifications,
  designs,
  designElements,
  customFonts,
  imageAssets,
  exportJobs,
};
