(() => {
  const itemIds = ["demo-item-123", "demo-item-456", "demo-item-789"];
  const queueKey = "favoriteQueue";
  const debounceMs = 500;

  const elements = {
    itemId: document.getElementById("item-id"),
    itemSelect: document.getElementById("item-select"),
    favoriteBtn: document.getElementById("favorite-btn"),
    statusText: document.getElementById("status-text"),
    confirmedText: document.getElementById("confirmed-text"),
    queueText: document.getElementById("queue-text"),
    toast: document.getElementById("toast"),
  };

  let currentItemId = itemIds[0];
  const uiByItem = {};
  const confirmedByItem = {};
  const pendingActions = new Map();
  const pendingTimers = new Map();
  let favoritesByItem = {};
  let isSending = false;

  function setCurrentItem(itemId) {
    currentItemId = itemId;
    elements.itemId.textContent = itemId;
    applyItemState(itemId);
  }

  function getUiState(itemId) {
    return Boolean(uiByItem[itemId]);
  }

  function getConfirmedState(itemId) {
    return Boolean(confirmedByItem[itemId]);
  }

  function loadQueue() {
    try {
      const raw = localStorage.getItem(queueKey);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  function saveQueue(queue) {
    localStorage.setItem(queueKey, JSON.stringify(queue));
    elements.queueText.textContent = String(queue.length);
  }

  function upsertQueue(action) {
    const queue = loadQueue().filter((entry) => entry.itemId !== action.itemId);
    queue.push(action);
    saveQueue(queue);
    return queue;
  }

  function removeFromQueue(txId) {
    const queue = loadQueue().filter((entry) => entry.clientTxId !== txId);
    saveQueue(queue);
    return queue;
  }

  function setStatus(text) {
    elements.statusText.textContent = text;
  }

  function updateButton() {
    const currentFavorite = getUiState(currentItemId);
    elements.favoriteBtn.classList.toggle("active", currentFavorite);
    elements.favoriteBtn.textContent = currentFavorite ? "♥ Favorited" : "♡ Favorite";
    elements.confirmedText.textContent = getConfirmedState(currentItemId) ? "Yes" : "No";
  }

  function showToast(message, type = "info") {
    elements.toast.textContent = message;
    elements.toast.className = `toast ${type}`;
    elements.toast.classList.add("visible");
    window.clearTimeout(showToast._timer);
    showToast._timer = window.setTimeout(() => {
      elements.toast.classList.remove("visible");
    }, 2400);
  }

  function newClientTxId() {
    if (crypto && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
    return `tx-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function buildAction(itemId, favorite) {
    return {
      itemId,
      favorite,
      clientTxId: newClientTxId(),
      clientTs: Date.now(),
    };
  }

  async function sendAction(action, { useKeepalive } = { useKeepalive: false }) {
    const response = await fetch("/api/favorite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(action),
      keepalive: useKeepalive,
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.error || "request_failed");
    }
    return response.json();
  }

  async function flushQueue() {
    const queue = loadQueue();
    if (queue.length === 0) {
      elements.queueText.textContent = "0";
      return;
    }
    setStatus("Syncing queued actions...");
    for (const entry of queue) {
      try {
        await sendAction(entry);
        removeFromQueue(entry.clientTxId);
        confirmedByItem[entry.itemId] = entry.favorite;
        uiByItem[entry.itemId] = entry.favorite;
        if (entry.itemId === currentItemId) {
          updateButton();
        }
      } catch {
        // keep in queue for next retry
      }
    }
    setStatus("Idle");
  }

  async function sendPending(itemId, isFinal = false) {
    const action = pendingActions.get(itemId);
    if (!action) {
      return;
    }
    pendingActions.delete(itemId);
    upsertQueue(action);

    try {
      isSending = true;
      setStatus("Sending...");
      await sendAction(action, { useKeepalive: isFinal });
      removeFromQueue(action.clientTxId);
      confirmedByItem[action.itemId] = action.favorite;
      uiByItem[action.itemId] = action.favorite;
      if (action.itemId === currentItemId) {
        updateButton();
      }
      setStatus("Synced");
    } catch {
      uiByItem[action.itemId] = getConfirmedState(action.itemId);
      if (action.itemId === currentItemId) {
        updateButton();
        showToast("Network issue. Saved locally and will retry.", "warn");
      }
      setStatus("Retry queued");
    } finally {
      isSending = false;
    }
  }

  function scheduleSend(itemId) {
    if (pendingTimers.has(itemId)) {
      window.clearTimeout(pendingTimers.get(itemId));
    }
    const timer = window.setTimeout(() => {
      sendPending(itemId, false);
    }, debounceMs);
    pendingTimers.set(itemId, timer);
  }

  function fireAndForget(action) {
    const payload = JSON.stringify(action);
    if (navigator.sendBeacon) {
      const blob = new Blob([payload], { type: "application/json" });
      navigator.sendBeacon("/api/favorite", blob);
      return;
    }
    fetch("/api/favorite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
      keepalive: true,
    }).catch(() => {});
  }

  function flushOnPageHide() {
    for (const action of pendingActions.values()) {
      upsertQueue(action);
    }
    pendingActions.clear();
    const queue = loadQueue();
    queue.forEach((entry) => fireAndForget(entry));
  }

  async function fetchState() {
    try {
      const response = await fetch("/api/state");
      if (!response.ok) {
        return;
      }
      const body = await response.json();
      if (body && body.favorites) {
        favoritesByItem = body.favorites;
      }
    } catch {
      // ignore
    }
  }

  function applyItemState(itemId) {
    const serverValue = Boolean(favoritesByItem[itemId]);
    confirmedByItem[itemId] = serverValue;
    uiByItem[itemId] = serverValue;
    updateButton();
  }

  elements.favoriteBtn.addEventListener("click", () => {
    const nextFavorite = !getUiState(currentItemId);
    uiByItem[currentItemId] = nextFavorite;
    updateButton();
    setStatus("Optimistic update");

    const action = buildAction(currentItemId, nextFavorite);
    pendingActions.set(currentItemId, action);
    scheduleSend(currentItemId);
  });

  window.addEventListener("online", () => {
    flushQueue();
  });

  window.addEventListener("pagehide", () => {
    flushOnPageHide();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      flushOnPageHide();
    }
  });

  itemIds.forEach((id) => {
    const option = document.createElement("option");
    option.value = id;
    option.textContent = id;
    elements.itemSelect.append(option);
  });
  elements.itemSelect.value = currentItemId;

  elements.itemSelect.addEventListener("change", (event) => {
    if (isSending) {
      setStatus("Sending...");
    } else {
      setStatus("Idle");
    }
    setCurrentItem(event.target.value);
  });

  elements.queueText.textContent = String(loadQueue().length);

  fetchState()
    .then(() => {
      setCurrentItem(currentItemId);
    })
    .finally(() => {
      updateButton();
      flushQueue().catch(() => {});
    });
})();

