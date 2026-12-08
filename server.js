import express from 'express';
import net from 'node:net';
import crypto from 'node:crypto';

const app = express();

function probe(port) {
  return new Promise(resolve => {
    const started = Date.now();
    const socket = net.createConnection({ host: 'pm.paynkolay.com.tr', port });
    let settled = false;
    const finish = result => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ port, ...result, elapsedMs: Date.now() - started });
    };
    socket.setTimeout(7000);
    socket.once('connect', () => finish({ reachable: true, remoteAddress: socket.remoteAddress || null }));
    socket.once('timeout', () => finish({ reachable: false, error: 'TIMEOUT' }));
    socket.once('error', error => finish({ reachable: false, error: error.code || 'CONNECTION_ERROR' }));
  });
}

app.get('/api/imap-connectivity', async (req, res) => {
  const supplied = String(req.headers.authorization || '').replace(/^Bearer\\s+/i, '') || String(req.query.token || '');
  const expected = String(process.env.IMAP_DIAGNOSTIC_TOKEN || '');
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  if (!expected || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const results = await Promise.all([probe(993), probe(143)]);
  res.json({
    host: 'pm.paynkolay.com.tr',
    dnsAndTcp: results,
    conclusion: results.some(x => x.reachable) ? 'At least one IMAP port accepts TCP connections from this Vercel function.' : 'Neither IMAP port accepted a TCP connection from this Vercel function.'
  });
});

export default app;
