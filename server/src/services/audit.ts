import { db } from '../db.js';

/**
 * Write an audit row. The call is fire-and-forget: a failed audit write must not
 * break the user's request, but it is logged.
 */
export function audit(
  actorId: number | null,
  action: string,
  targetType: string,
  targetId: number | string | null,
  summary: string,
): void {
  void db
    .exec(
      `INSERT INTO audit_logs (actor_id, action, target_type, target_id, summary)
       VALUES (?, ?, ?, ?, ?)`,
      [actorId, action, targetType, targetId === null ? null : String(targetId), summary],
    )
    .catch((err: Error) => console.error('Audit write failed:', err.message));
}
