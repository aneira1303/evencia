// Server-Sent Events hub: one open stream per browser tab, keyed by user id.
const clients = new Map();
export function addClient(userId, res) {
  if (!clients.has(userId)) clients.set(userId, new Set());
  clients.get(userId).add(res);
  res.on('close', () => { clients.get(userId)?.delete(res); if (!clients.get(userId)?.size) clients.delete(userId); });
}
export function push(userId, data) { for (const res of clients.get(userId) || []) res.write(`data: ${JSON.stringify(data)}\n\n`); }
