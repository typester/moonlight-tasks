// Finding a character by name: player_lowercase_username_state gives the entity id, user_state the account identity
// that user_region_state (the region the character is in) is keyed by.

import { query } from "@/relay/oneshot";
import { GLOBAL_MODULE, GLOBAL_TABLES } from "./descs";

export interface FoundPlayer {
  entityId: string;
  name: string;
  identity: string;
}

const NAME = /^[\p{L}\p{N}_]{1,32}$/u;
const IDENTITY = /^(0x)?[0-9a-fA-F]{2,128}$/;

export function validName(name: string): boolean {
  return NAME.test(name.trim());
}

export async function lookUp(name: string): Promise<FoundPlayer | null> {
  const lower = name.trim().toLowerCase();
  if (!NAME.test(lower)) return null;
  const hit = await query(GLOBAL_MODULE, GLOBAL_TABLES, [
    `SELECT * FROM player_lowercase_username_state WHERE username_lowercase = '${lower}'`,
  ]);
  const row = hit.get("player_lowercase_username_state")?.[0];
  if (!row) return null;
  const entityId = String(row.entity_id);
  const more = await query(GLOBAL_MODULE, GLOBAL_TABLES, [
    `SELECT * FROM user_state WHERE entity_id = ${entityId}`,
    `SELECT * FROM player_username_state WHERE entity_id = ${entityId}`,
  ]);
  const raw = String(more.get("user_state")?.[0]?.identity ?? "");
  if (!IDENTITY.test(raw)) return null;
  const identity = raw.startsWith("0x") ? raw : `0x${raw}`;
  const shown = String(more.get("player_username_state")?.[0]?.username ?? name.trim());
  return { entityId, name: shown, identity };
}
