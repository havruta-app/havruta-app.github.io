// Minimal Nostr relay for local tests: stores regular events, forwards ephemeral ones (kinds 20000-29999).
// Start with: bash .claude/skills/havruta-social-qa/start-relay.sh   (listens on ws://localhost:7777)
const { WebSocketServer } = require('ws');
const wss = new WebSocketServer({ port: Number(process.env.RELAY_PORT ?? 7777) });
const stored = []; const subs = new Map(); let n = 0;
const match = (f, e) => (!f.ids || f.ids.includes(e.id)) && (!f.kinds || f.kinds.includes(e.kind)) && (!f.since || e.created_at >= f.since) && (!f.until || e.created_at <= f.until) && (!f.authors || f.authors.includes(e.pubkey)) &&
  Object.keys(f).filter(k => k[0] === '#').every(k => e.tags.some(t => t[0] === k.slice(1) && f[k].includes(t[1])));
wss.on('connection', ws => {
  const mine = new Map(); subs.set(ws, mine);
  ws.on('message', raw => {
    const [type, a, ...rest] = JSON.parse(raw);
    if (type === 'EVENT') {
      n++; ws.send(JSON.stringify(['OK', a.id, true, '']));
      if (!(a.kind >= 20000 && a.kind < 30000)) stored.push(a);
      for (const [c, s] of subs) for (const [id, fs] of s) if (fs.some(f => match(f, a))) c.send(JSON.stringify(['EVENT', id, a]));
    } else if (type === 'REQ') {
      mine.set(a, rest);
      for (const e of stored) if (rest.some(f => match(f, e))) ws.send(JSON.stringify(['EVENT', a, e]));
      ws.send(JSON.stringify(['EOSE', a]));
    } else if (type === 'CLOSE') mine.delete(a);
  });
  ws.on('close', () => subs.delete(ws));
});
setInterval(() => process.stdout.write(`events:${n}\n`), 10000);
