/**
 * Multi-User Load & Concurrency Simulation for KDKMP Server
 * Tests:
 *   1. 150 simultaneous SSE streams + presence coalescing
 *   2. 50 concurrent staff session claims + 100 idle verifyOnly heartbeats
 *   3. 80 concurrent POS transactions hitting shared product SKU (stock delta conservation)
 *   4. 200 concurrent public catalog reads (gzip + ETag 304) + 60 concurrent Mart orders
 *
 * Usage: node scripts/simulate-multiuser.mjs [baseUrl]
 */

import http from 'http';
import crypto from 'crypto';

const BASE_URL = process.argv[2] || 'http://127.0.0.1:3000';

function percentile(arr, p) {
  if (!arr.length) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

function summarizeLatencies(latencies) {
  return {
    count: latencies.length,
    minMs: latencies.length ? Number(Math.min(...latencies).toFixed(2)) : 0,
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    p99Ms: percentile(latencies, 99),
    maxMs: latencies.length ? Number(Math.max(...latencies).toFixed(2)) : 0,
  };
}

async function timedJson(path, options = {}) {
  const t0 = performance.now();
  const res = await fetch(`${BASE_URL}${path}`, {
    method: options.method || 'GET',
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  const dt = performance.now() - t0;
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, ok: res.ok, dt, headers: res.headers, bytes: Buffer.byteLength(text), json };
}

function openSseClient(clientId, idx) {
  return new Promise((resolve) => {
    const u = new URL(`${BASE_URL}/api/live/stream`);
    u.searchParams.set('clientId', clientId);
    u.searchParams.set('userName', `SimUser-${idx}`);
    u.searchParams.set('position', idx % 3 === 0 ? 'Kasir' : 'Gudang');
    u.searchParams.set('shift', 'Shift Pagi');

    const stats = {
      connected: false,
      initReceived: false,
      updateEvents: 0,
      presenceEvents: 0,
      martOrderEvents: 0,
      maxDeltaProductCount: 0,
      error: null,
      close: () => {},
    };

    const req = http.get(u, (res) => {
      if (res.statusCode !== 200) {
        stats.error = `HTTP ${res.statusCode}`;
        resolve(stats);
        return;
      }
      stats.connected = true;
      let buf = '';
      let currentEvent = 'message';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        buf += chunk;
        let nl;
        while ((nl = buf.indexOf('\n\n')) !== -1) {
          const frame = buf.slice(0, nl);
          buf = buf.slice(nl + 2);
          for (const line of frame.split('\n')) {
            if (line.startsWith('event:')) {
              currentEvent = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              const raw = line.slice(5).trim();
              if (currentEvent === 'init') {
                stats.initReceived = true;
              } else if (currentEvent === 'presence') {
                stats.presenceEvents += 1;
              } else if (currentEvent === 'marketplace-order') {
                stats.martOrderEvents += 1;
              } else if (currentEvent === 'update') {
                stats.updateEvents += 1;
                try {
                  const parsed = JSON.parse(raw);
                  const prodLen = Array.isArray(parsed?.delta?.products) ? parsed.delta.products.length : 0;
                  if (prodLen > stats.maxDeltaProductCount) {
                    stats.maxDeltaProductCount = prodLen;
                  }
                } catch {
                  // ignore
                }
              }
            }
          }
          currentEvent = 'message';
        }
      });
      stats.close = () => {
        try {
          req.destroy();
        } catch {
          // ignore
        }
      };
      resolve(stats);
    });
    req.on('error', (err) => {
      stats.error = err.message;
      resolve(stats);
    });
    setTimeout(() => {
      if (!stats.connected && !stats.error) {
        stats.error = 'SSE connect timeout';
        try {
          req.destroy();
        } catch {
          // ignore
        }
        resolve(stats);
      }
    }, 8000);
  });
}

async function main() {
  const report = {
    baseUrl: BASE_URL,
    startedAt: new Date().toISOString(),
    steps: {},
  };

  // Seed or verify initial live store state has a test SKU
  const stateBefore = await timedJson('/api/live/state');
  const existingProducts = Array.isArray(stateBefore.json?.state?.products)
    ? stateBefore.json.state.products
    : [];
  const simProductId = 'SIM-LOAD-SKU-001';
  const initialStock = 500;

  if (!stateBefore.json?.initialized || !existingProducts.some((p) => p.id === simProductId)) {
    await timedJson('/api/live/publish', {
      method: 'POST',
      body: {
        clientId: 'sim-seed-client',
        action: 'stock',
        summary: 'Seed SKU simulasi multi-user',
        flags: { changedProductIds: [simProductId] },
        state: {
          products: [
            {
              id: simProductId,
              sku: 'SIM-001',
              name: 'Beras Simulasi Load 5kg',
              category: 'Sembako',
              buyPrice: 60000,
              sellPrice: 70000,
              stock: initialStock,
              unit: 'Sak',
              publishToMart: true,
              syncStatus: 'pending',
            },
          ],
        },
      },
    });
  }

  // 1. Open 150 concurrent SSE clients
  const SSE_COUNT = 150;
  const tSse0 = performance.now();
  const sseClients = await Promise.all(
    Array.from({ length: SSE_COUNT }, (_, i) => openSseClient(`sim_sse_${i}_${crypto.randomBytes(2).toString('hex')}`, i))
  );
  await new Promise((r) => setTimeout(r, 450));
  const sseConnected = sseClients.filter((c) => c.connected && c.initReceived).length;
  const sseErrors = sseClients.filter((c) => c.error).map((c) => c.error);
  report.steps.sseConnections = {
    requested: SSE_COUNT,
    connectedWithInit: sseConnected,
    errorCount: sseErrors.length,
    setupMs: Number((performance.now() - tSse0).toFixed(2)),
  };

  // 2. Concurrent Staff Session Claims (50 users) + 100 verifyOnly heartbeats
  const SESSION_COUNT = 50;
  const sessionPayloads = Array.from({ length: SESSION_COUNT }, (_, i) => ({
    name: `Staff Simulasi ${i}`,
    position: i % 2 === 0 ? 'Kasir' : 'Gudang',
    shift: 'Shift Pagi',
    loginId: `LGN-SIM-${i}`,
    deviceId: `dev_sim_${i}_${crypto.randomBytes(4).toString('hex')}`,
    deviceLabel: 'Simulasi Load Node',
  }));

  const claimLatencies = [];
  const claimResults = await Promise.all(
    sessionPayloads.map(async (p) => {
      const r = await timedJson('/api/session/claim', { method: 'POST', body: p });
      claimLatencies.push(r.dt);
      return r;
    })
  );
  const claimOk = claimResults.filter((r) => r.ok && r.json?.ok).length;

  const verifyLatencies = [];
  const verifyResults = await Promise.all(
    sessionPayloads.flatMap((p, idx) =>
      [0, 1].map(async () => {
        const token = claimResults[idx]?.json?.sessionToken;
        const r = await timedJson('/api/session/claim', {
          method: 'POST',
          body: { ...p, sessionToken: token, verifyOnly: true },
        });
        verifyLatencies.push(r.dt);
        return r;
      })
    )
  );
  const verifyOk = verifyResults.filter((r) => r.ok && r.json?.ok).length;
  report.steps.sessions = {
    claimRequested: SESSION_COUNT,
    claimOk,
    claimLatency: summarizeLatencies(claimLatencies),
    verifyRequested: verifyResults.length,
    verifyOk,
    verifyLatency: summarizeLatencies(verifyLatencies),
  };

  // 3. 80 Concurrent POS Transactions deducting 2 units each from SIM-LOAD-SKU-001 (expected deduction = 160)
  const POS_CONCURRENT = 80;
  const QTY_PER_TRX = 2;
  const posLatencies = [];
  const posResults = await Promise.all(
    Array.from({ length: POS_CONCURRENT }, (_, i) => {
      const trxId = `TRX-SIM-${Date.now().toString(36)}-${i}`;
      return timedJson('/api/live/publish', {
        method: 'POST',
        body: {
          clientId: `sim-pos-${i}`,
          action: 'pos',
          summary: `Penjualan Simulasi #${i}`,
          actor: { name: `Kasir ${i % 10}`, position: 'Kasir', shift: 'Shift Pagi' },
          state: {
            transactions: [
              {
                id: trxId,
                date: new Date().toISOString(),
                cashier: `Kasir ${i % 10}`,
                method: i % 2 === 0 ? 'Tunai' : 'QRIS',
                total: 140000,
                items: [{ id: simProductId, name: 'Beras Simulasi Load 5kg', qty: QTY_PER_TRX, price: 70000 }],
                syncStatus: 'pending',
              },
            ],
          },
        },
      }).then((r) => {
        posLatencies.push(r.dt);
        return r;
      });
    })
  );
  const posOk = posResults.filter((r) => r.ok && r.json?.ok).length;

  await new Promise((r) => setTimeout(r, 350));
  const stateAfterPos = await timedJson('/api/live/state');
  const simProdAfter = (stateAfterPos.json?.state?.products || []).find((p) => p.id === simProductId);
  const expectedFinalStock = initialStock - posOk * QTY_PER_TRX;

  report.steps.concurrentPos = {
    requested: POS_CONCURRENT,
    succeeded: posOk,
    expectedStock: expectedFinalStock,
    actualStock: simProdAfter?.stock,
    stockConservationExact: simProdAfter?.stock === expectedFinalStock,
    latency: summarizeLatencies(posLatencies),
    sampleMaxDeltaProductsBroadcast: Math.max(...sseClients.map((c) => c.maxDeltaProductCount), 0),
  };

  // 4. 200 Concurrent Public Catalog Reads (with ETag 304 test) + 60 Concurrent KDKMP Mart Orders
  const catFirst = await timedJson('/api/public/catalog');
  const etag = catFirst.headers.get('etag');
  const catLatencies = [];
  const cat304Latencies = [];

  const catReads = await Promise.all(
    Array.from({ length: 100 }, async () => {
      const r = await timedJson('/api/public/catalog');
      catLatencies.push(r.dt);
      return r;
    })
  );
  const cat304Reads = etag
    ? await Promise.all(
        Array.from({ length: 100 }, async () => {
          const r = await timedJson('/api/public/catalog', {
            headers: { 'If-None-Match': etag },
          });
          cat304Latencies.push(r.dt);
          return r;
        })
      )
    : [];

  const ORDER_CONCURRENT = 60;
  const orderLatencies = [];
  const orderResults = await Promise.all(
    Array.from({ length: ORDER_CONCURRENT }, (_, i) =>
      timedJson('/api/public/order', {
        method: 'POST',
        body: {
          tenantId: 'demo',
          customerName: `Pembeli Simulasi ${i}`,
          customerPhone: `08120000${String(i).padStart(4, '0')}`,
          customerAddress: 'Jl. Koperasi No. 1',
          paymentMethod: 'COD',
          items: [{ productId: simProductId, name: 'Beras Simulasi Load 5kg', qty: 1, price: 70000 }],
        },
      }).then((r) => {
        orderLatencies.push(r.dt);
        return r;
      })
    )
  );
  const orderOk = orderResults.filter((r) => r.status === 201 && r.json?.ok).length;

  await new Promise((r) => setTimeout(r, 350));
  const avgUpdatesPerSse =
    sseClients.reduce((s, c) => s + c.updateEvents, 0) / Math.max(1, sseClients.length);
  const avgMartOrdersPerSse =
    sseClients.reduce((s, c) => s + c.martOrderEvents, 0) / Math.max(1, sseClients.length);

  report.steps.kdkmpMartPublic = {
    catalog200Ok: catReads.filter((r) => r.status === 200).length,
    catalog200Latency: summarizeLatencies(catLatencies),
    catalog304Ok: cat304Reads.filter((r) => r.status === 304).length,
    catalog304Latency: summarizeLatencies(cat304Latencies),
    ordersRequested: ORDER_CONCURRENT,
    ordersCreated: orderOk,
    orderLatency: summarizeLatencies(orderLatencies),
    avgUpdatesReceivedPerSseClient: Number(avgUpdatesPerSse.toFixed(1)),
    avgMartOrderEventsPerSseClient: Number(avgMartOrdersPerSse.toFixed(1)),
  };

  // Cleanup simulated sessions & SSE clients
  await Promise.all(
    sessionPayloads.map((p, idx) =>
      timedJson('/api/session/release', {
        method: 'POST',
        body: {
          name: p.name,
          deviceId: p.deviceId,
          sessionToken: claimResults[idx]?.json?.sessionToken,
          loginId: p.loginId,
        },
      })
    )
  );
  for (const c of sseClients) c.close();

  report.finishedAt = new Date().toISOString();
  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
