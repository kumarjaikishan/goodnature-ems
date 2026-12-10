const jwt = require("jsonwebtoken");
let clients = [];

function eventsHandler(req, res) {
  const token = req.query.token;
  if (!token) {
    return res.status(401).end();
  }

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_Key);
  } catch (error) {
    console.error("Invalid SSE token:", error.message);
    return res.status(403).end();
  }

  res.set({
    'Content-Type': 'text/event-stream',
    'Connection': 'keep-alive',
    'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no', // Prevent Nginx / reverse proxies from buffering SSE
  });

  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  const companyId = decoded.companyId;
  const userId = decoded.id;
  const branchId = decoded?.branchIds;
  const role = decoded?.role;

  const client = { res, companyId, userId, branchId, role };
  clients.push(client);

  // Send initial comment so proxies immediately open the stream
  try {
    res.write(`: connected\n\n`);
  } catch {
    // Ignore write error on immediate disconnect
  }

  const heartbeat = setInterval(() => {
    if (res.writableEnded || res.destroyed) {
      clearInterval(heartbeat);
      clients = clients.filter(c => c.res !== res);
      return;
    }
    try {
      res.write(`: ping\n\n`);
    } catch {
      clearInterval(heartbeat);
      clients = clients.filter(c => c.res !== res);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    clients = clients.filter(c => c.res !== res);
  });
}

// checkOut, checkin
function sendToClients(data, companyId = null, branchId = '') {
  const payload = `data: ${JSON.stringify(data)}\n\n`;
  clients = clients.filter((c) => !c.res.writableEnded && !c.res.destroyed);

  clients
    .filter((c) => !companyId || !c.companyId || c.companyId === companyId || c.companyId?.toString() === companyId?.toString())
    .forEach((client) => {
      try {
        if (client.role == "manager" && branchId) {
          if (client.branchId && (client.branchId.includes(branchId.toString()) || client.branchId === branchId.toString())) {
            client.res.write(payload);
          }
        } else {
          client.res.write(payload);
        }
      } catch {
        clients = clients.filter(c => c.res !== client.res);
      }
    });
}

module.exports = {
  eventsHandler,
  sendToClients
};
