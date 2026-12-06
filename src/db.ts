import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

/**
 * Persistência SQLite (better-sqlite3, síncrono, prepared statements em tudo).
 * Eventos são append-only: nunca UPDATE nem DELETE em `events`.
 * Dinheiro sempre em centavos inteiros.
 */

export type ChargeStatus =
  | "pending"
  | "paid"
  | "expired"
  | "refunded"
  | "partially_refunded";

export type WebhookStatus = "pending" | "delivered" | "dead";

export interface ChargeRow {
  id: string;
  amount_cents: number;
  paid_amount_cents: number;
  refunded_amount_cents: number;
  description: string | null;
  status: ChargeStatus;
  brcode: string;
  webhook_url: string | null;
  created_at: string;
  expires_at: string;
  paid_at: string | null;
}

export interface EventRow {
  id: number;
  charge_id: string;
  type: string;
  payload: string;
  created_at: string;
}

export interface WebhookDeliveryRow {
  id: number;
  charge_id: string;
  url: string;
  event_type: string;
  payload: string;
  signature: string;
  attempts: number;
  status: WebhookStatus;
  last_error: string | null;
  next_retry_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface DlqRow {
  id: number;
  webhook_id: number;
  charge_id: string;
  event_type: string;
  payload: string;
  failed_at: string;
  reason: string;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS charges (
  id TEXT PRIMARY KEY,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  paid_amount_cents INTEGER NOT NULL DEFAULT 0 CHECK (paid_amount_cents >= 0),
  refunded_amount_cents INTEGER NOT NULL DEFAULT 0 CHECK (refunded_amount_cents >= 0),
  description TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending','paid','expired','refunded','partially_refunded')),
  brcode TEXT NOT NULL,
  webhook_url TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  paid_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_charges_status ON charges(status);
CREATE INDEX IF NOT EXISTS idx_charges_created ON charges(created_at);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  charge_id TEXT NOT NULL REFERENCES charges(id),
  type TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_charge ON events(charge_id, id);

CREATE TABLE IF NOT EXISTS webhooks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  charge_id TEXT NOT NULL REFERENCES charges(id),
  url TEXT NOT NULL,
  event_type TEXT NOT NULL,
  payload TEXT NOT NULL,
  signature TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','delivered','dead')),
  last_error TEXT,
  next_retry_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_webhooks_status ON webhooks(status, next_retry_at);

CREATE TABLE IF NOT EXISTS dlq (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  webhook_id INTEGER NOT NULL REFERENCES webhooks(id),
  charge_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  payload TEXT NOT NULL,
  failed_at TEXT NOT NULL,
  reason TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_dlq_charge ON dlq(charge_id);
`;

export class PixMockDb {
  private db: Database.Database;

  constructor(dbPath: string) {
    if (dbPath !== ":memory:") {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new Database(dbPath);
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");
    this.db.exec(SCHEMA);
  }

  close(): void {
    this.db.close();
  }

  // ---- charges -----------------------------------------------------------
  insertCharge(row: Omit<ChargeRow, "paid_amount_cents" | "refunded_amount_cents" | "paid_at">): void {
    this.db
      .prepare(
        `INSERT INTO charges (id, amount_cents, description, status, brcode, webhook_url, created_at, expires_at)
         VALUES (@id, @amount_cents, @description, @status, @brcode, @webhook_url, @created_at, @expires_at)`,
      )
      .run(row);
  }

  getCharge(id: string): ChargeRow | undefined {
    return this.db.prepare("SELECT * FROM charges WHERE id = ?").get(id) as ChargeRow | undefined;
  }

  listCharges(status?: ChargeStatus, limit = 50): ChargeRow[] {
    const capped = Math.min(Math.max(limit, 1), 100);
    if (status) {
      return this.db
        .prepare("SELECT * FROM charges WHERE status = ? ORDER BY created_at DESC, id DESC LIMIT ?")
        .all(status, capped) as ChargeRow[];
    }
    return this.db
      .prepare("SELECT * FROM charges ORDER BY created_at DESC, id DESC LIMIT ?")
      .all(capped) as ChargeRow[];
  }

  updateCharge(
    id: string,
    patch: Partial<Pick<ChargeRow, "status" | "paid_amount_cents" | "refunded_amount_cents" | "paid_at">>,
  ): void {
    const sets: string[] = [];
    const params: Record<string, unknown> = { id };
    for (const [key, value] of Object.entries(patch)) {
      sets.push(`${key} = @${key}`);
      params[key] = value;
    }
    if (sets.length === 0) return;
    this.db.prepare(`UPDATE charges SET ${sets.join(", ")} WHERE id = @id`).run(params);
  }

  // ---- events (append-only) ----------------------------------------------
  insertEvent(chargeId: string, type: string, payload: Record<string, unknown>): EventRow {
    const now = new Date().toISOString();
    const info = this.db
      .prepare("INSERT INTO events (charge_id, type, payload, created_at) VALUES (?, ?, ?, ?)")
      .run(chargeId, type, JSON.stringify(payload), now);
    return {
      id: Number(info.lastInsertRowid),
      charge_id: chargeId,
      type,
      payload: JSON.stringify(payload),
      created_at: now,
    };
  }

  listEvents(chargeId?: string, limit = 100): EventRow[] {
    const capped = Math.min(Math.max(limit, 1), 500);
    if (chargeId) {
      return this.db
        .prepare("SELECT * FROM events WHERE charge_id = ? ORDER BY id ASC LIMIT ?")
        .all(chargeId, capped) as EventRow[];
    }
    return this.db.prepare("SELECT * FROM events ORDER BY id DESC LIMIT ?").all(capped) as EventRow[];
  }

  // ---- webhooks ----------------------------------------------------------
  insertWebhookDelivery(row: {
    charge_id: string;
    url: string;
    event_type: string;
    payload: string;
    signature: string;
  }): WebhookDeliveryRow {
    const now = new Date().toISOString();
    const info = this.db
      .prepare(
        `INSERT INTO webhooks (charge_id, url, event_type, payload, signature, created_at, updated_at)
         VALUES (@charge_id, @url, @event_type, @payload, @signature, @created_at, @updated_at)`,
      )
      .run({ ...row, created_at: now, updated_at: now });
    const created = this.getWebhookDelivery(Number(info.lastInsertRowid));
    if (!created) throw new Error("Falha ao criar registro de webhook");
    return created;
  }

  getWebhookDelivery(id: number): WebhookDeliveryRow | undefined {
    return this.db.prepare("SELECT * FROM webhooks WHERE id = ?").get(id) as
      | WebhookDeliveryRow
      | undefined;
  }

  listWebhookDeliveries(chargeId?: string, status?: WebhookStatus, limit = 50): WebhookDeliveryRow[] {
    const capped = Math.min(Math.max(limit, 1), 100);
    if (chargeId && status) {
      return this.db
        .prepare(
          "SELECT * FROM webhooks WHERE charge_id = ? AND status = ? ORDER BY id DESC LIMIT ?",
        )
        .all(chargeId, status, capped) as WebhookDeliveryRow[];
    }
    if (chargeId) {
      return this.db
        .prepare("SELECT * FROM webhooks WHERE charge_id = ? ORDER BY id DESC LIMIT ?")
        .all(chargeId, capped) as WebhookDeliveryRow[];
    }
    if (status) {
      return this.db
        .prepare("SELECT * FROM webhooks WHERE status = ? ORDER BY id DESC LIMIT ?")
        .all(status, capped) as WebhookDeliveryRow[];
    }
    return this.db.prepare("SELECT * FROM webhooks ORDER BY id DESC LIMIT ?").all(capped) as WebhookDeliveryRow[];
  }

  updateWebhookDelivery(
    id: number,
    patch: Partial<Pick<WebhookDeliveryRow, "attempts" | "status" | "last_error" | "next_retry_at">>,
  ): void {
    const sets: string[] = ["updated_at = @updated_at"];
    const params: Record<string, unknown> = { id, updated_at: new Date().toISOString() };
    for (const [key, value] of Object.entries(patch)) {
      sets.push(`${key} = @${key}`);
      params[key] = value;
    }
    this.db.prepare(`UPDATE webhooks SET ${sets.join(", ")} WHERE id = @id`).run(params);
  }

  // ---- DLQ ---------------------------------------------------------------
  insertDlq(row: {
    webhook_id: number;
    charge_id: string;
    event_type: string;
    payload: string;
    reason: string;
  }): void {
    this.db
      .prepare(
        `INSERT INTO dlq (webhook_id, charge_id, event_type, payload, failed_at, reason)
         VALUES (@webhook_id, @charge_id, @event_type, @payload, @failed_at, @reason)`,
      )
      .run({ ...row, failed_at: new Date().toISOString() });
  }

  listDlq(limit = 50): DlqRow[] {
    const capped = Math.min(Math.max(limit, 1), 100);
    return this.db.prepare("SELECT * FROM dlq ORDER BY id DESC LIMIT ?").all(capped) as DlqRow[];
  }

  countDlq(): number {
    const row = this.db.prepare("SELECT COUNT(*) AS n FROM dlq").get() as { n: number };
    return row.n;
  }
}
