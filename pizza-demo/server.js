'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT || 3000);
const INDEX_HTML = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const SEED = JSON.parse(fs.readFileSync(path.join(__dirname, 'db.json'), 'utf8'));

function createHandler() {
  const toppings = SEED.toppings.map((t) => ({ ...t }));
  let pizzas = SEED.pizzas.map((p) => ({
    ...p,
    toppings: p.toppings.map((t) => ({ ...t }))
  }));
  let nextId = pizzas.reduce((max, p) => Math.max(max, p.id), 0) + 1;

  function sendJson(res, status, data) {
    const body = JSON.stringify(data);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(body)
    });
    res.end(body);
  }

  function readJsonBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        if (!raw) return resolve({});
        try {
          resolve(JSON.parse(raw));
        } catch (err) {
          reject(err);
        }
      });
      req.on('error', reject);
    });
  }

  return async function handleRequest(req, res) {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;

    if (pathname === '/api/toppings' && req.method === 'GET') {
      return sendJson(res, 200, toppings);
    }

    if (pathname === '/api/pizzas' && req.method === 'GET') {
      return sendJson(res, 200, pizzas);
    }

    if (pathname === '/api/pizzas' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const created = {
          id: nextId++,
          name: body.name || '',
          toppings: Array.isArray(body.toppings) ? body.toppings : []
        };
        pizzas.push(created);
        return sendJson(res, 201, created);
      } catch {
        return sendJson(res, 400, { error: 'Invalid JSON' });
      }
    }

    const pizzaMatch = pathname.match(/^\/api\/pizzas\/(\d+)$/);
    if (pizzaMatch) {
      const id = Number(pizzaMatch[1]);
      if (req.method === 'GET') {
        const found = pizzas.find((p) => p.id === id);
        return found ? sendJson(res, 200, found) : sendJson(res, 404, { error: 'Not found' });
      }
      if (req.method === 'PUT') {
        try {
          const body = await readJsonBody(req);
          const updated = {
            id,
            name: body.name || '',
            toppings: Array.isArray(body.toppings) ? body.toppings : []
          };
          const idx = pizzas.findIndex((p) => p.id === id);
          if (idx >= 0) {
            pizzas[idx] = updated;
          } else {
            pizzas.push(updated);
          }
          return sendJson(res, 200, updated);
        } catch {
          return sendJson(res, 400, { error: 'Invalid JSON' });
        }
      }
      if (req.method === 'DELETE') {
        pizzas = pizzas.filter((p) => p.id !== id);
        return sendJson(res, 200, {});
      }
    }

    if (req.method === 'HEAD') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end();
    }

    if (req.method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': Buffer.byteLength(INDEX_HTML)
      });
      return res.end(INDEX_HTML);
    }

    res.writeHead(404);
    res.end();
  };
}

if (require.main === module) {
  const server = http.createServer(createHandler());
  server.listen(PORT, () => {
    console.log(`pizza-demo listening on http://localhost:${PORT}`);
  });
}

module.exports = { createHandler };
