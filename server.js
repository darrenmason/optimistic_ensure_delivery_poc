const crypto = require("crypto");
const express = require("express");
const fs = require("fs");
const path = require("path");

const app = express();
const port = Number(process.env.PORT) || 3000;
const failRate = Number(process.env.FAIL_RATE ?? 0.1);

app.use(express.json({ limit: "100kb" }));
app.use(express.static(path.join(__dirname, "public")));

const dataDir = path.join(__dirname, "data");
const favoritesFile = path.join(dataDir, "favorites.json");
const favorites = new Map();
const processedTxIds = new Set();
const inFlightTxIds = new Set();

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toBool(value) {
  return Boolean(value);
}

function loadFavorites() {
  try {
    const raw = fs.readFileSync(favoritesFile, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      for (const [key, value] of Object.entries(parsed)) {
        favorites.set(key, Boolean(value));
      }
    }
  } catch (error) {
    if (error.code !== "ENOENT") {
      // eslint-disable-next-line no-console
      console.warn("Failed to load favorites:", error.message);
    }
  }
}

function persistFavorites() {
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const payload = JSON.stringify(Object.fromEntries(favorites), null, 2);
  fs.writeFileSync(favoritesFile, payload, "utf8");
}

loadFavorites();

app.post("/api/favorite", async (req, res) => {
  const { itemId, favorite, clientTxId, clientTs } = req.body || {};

  if (!itemId || typeof favorite !== "boolean" || !clientTxId) {
    return res.status(400).json({
      ok: false,
      error: "invalid_request",
      details: { itemId, favorite, clientTxId, clientTs },
    });
  }

  if (processedTxIds.has(clientTxId)) {
    return res.json({
      ok: true,
      duplicate: true,
      itemId,
      favorite: toBool(favorites.get(itemId)),
    });
  }

  if (inFlightTxIds.has(clientTxId)) {
    return res.status(202).json({ ok: true, inFlight: true });
  }

  inFlightTxIds.add(clientTxId);
  await delay(200 + Math.floor(Math.random() * 600));

  if (Math.random() < failRate) {
    inFlightTxIds.delete(clientTxId);
    return res.status(500).json({ ok: false, error: "simulated_failure" });
  }

  favorites.set(itemId, favorite);
  persistFavorites();
  processedTxIds.add(clientTxId);
  inFlightTxIds.delete(clientTxId);

  return res.json({
    ok: true,
    itemId,
    favorite,
    serverTs: Date.now(),
    serverTxId: crypto.randomUUID(),
  });
});

app.get("/api/state", (req, res) => {
  res.json({
    ok: true,
    favorites: Object.fromEntries(favorites),
    processedTxCount: processedTxIds.size,
    inFlightTxCount: inFlightTxIds.size,
  });
});

app.listen(port, () => {
  // eslint-disable-next-line no-console
  console.log(`POC server running on http://localhost:${port}`);
});

