/** Tells a channel, public or private, from a direct message, whose id starts with `D`. */
export function isChannelId(id: unknown): id is string {
  return typeof id === 'string' && /^[CG][A-Z0-9]+$/.test(id);
}
