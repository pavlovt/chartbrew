import { request } from "../api.rune";

export async function getChartPreview(chartId) {
  const response = await request(`/chart-previews/${encodeURIComponent(chartId)}`);
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.message || "The preview could not load"), { status: response.status });
  return { ...data.chart, preview: data.parsed };
}

export async function requestAiMemory(teamId, { method = "GET", id, text } = {}) {
  const response = await request(`/ai/memory${id ? `/${encodeURIComponent(id)}` : ""}?teamId=${teamId}`, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(["POST", "PATCH"].includes(method) ? { body: JSON.stringify({ teamId, text }) } : {}),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Could not update memory. Try again.");
  return data;
}

export async function getAiAvailability(teamId) {
  const params = new URLSearchParams({ teamId: String(teamId) });
  const response = await request(`/ai/availability?${params.toString()}`, {
    method: "GET",
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || "Chartbrew AI availability could not be checked");
  }
  return data;
}

export async function getAiConversations(teamId, options = {}) {
  const params = new URLSearchParams({ teamId: String(teamId) });
  if (options.limit != null) params.set("limit", String(options.limit));
  if (options.offset != null) params.set("offset", String(options.offset));
  if (options.studioChartId != null) params.set("studioChartId", String(options.studioChartId));
  const url = `/ai/conversations?${params.toString()}`;
  const response = await request(url, { method: "GET" });
  if (!response.ok) {
    throw new Error("Failed to fetch AI conversations");
  }

  return response.json();
}

export async function getAiConversation(conversationId, teamId) {
  const url = `/ai/conversations/${conversationId}?teamId=${teamId}`;
  const response = await request(url, { method: "GET" });

  if (!response.ok) {
    const error = new Error("Could not open this conversation. Try again.");
    error.status = response.status;
    throw error;
  }

  return response.json();
}

export async function assignAiStudioChart(conversationId, teamId, chartId) {
  const response = await request(`/ai/conversations/${conversationId}/studio`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ teamId, chartId }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Could not open this conversation. Try again.");
  return data;
}

export async function getAiTools(teamId) {
  const url = `/ai/tools?teamId=${teamId}`;
  const response = await request(url, { method: "GET" });
  if (!response.ok) {
    throw new Error("Failed to fetch AI tools");
  }

  return response.json();
}

export async function searchAiContext(teamId, options = {}) {
  const params = new URLSearchParams({ teamId: String(teamId) });
  if (options.query) params.set("query", options.query);
  if (options.type) params.set("type", options.type);
  if (options.limit) params.set("limit", String(options.limit));
  const response = await request(`/ai/context?${params.toString()}`, {
    method: "GET",
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || "Context could not be loaded");
  }
  return data;
}

export async function orchestrateAi(teamId, question, conversationHistory = [], aiConversationId, context = null) {
  const url = `/ai/orchestrate`;

  const body = {
    teamId,
    question,
    conversationHistory,
    aiConversationId,
    context
  };

  const response = await request(url, {
    headers: { "Content-Type": "application/json" },
    method: "POST",
    body: JSON.stringify(body)
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || "Failed to orchestrate AI");
  }

  return response.json();
}

export async function respondAi({
  activeChartId,
  action,
  aiConversationId,
  context = null,
  message,
  persistence = "persistent",
  sessionId,
  teamId,
}) {
  const response = await request(`/ai/respond`, {
    headers: { "Content-Type": "application/json" },
    method: "POST",
    body: JSON.stringify({
      activeChartId,
      action,
      aiConversationId,
      context,
      message,
      persistence,
      sessionId,
      teamId,
    }),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || "Chartbrew could not answer right now");
  }
  return response.json();
}

export async function placeAiChartPreview({
  action,
  aiConversationId,
  persistence,
  sessionId,
  teamId,
}) {
  const response = await request(`/ai/chart-previews/place`, {
    headers: { "Content-Type": "application/json" },
    method: "POST",
    body: JSON.stringify({
      action,
      aiConversationId,
      persistence,
      sessionId,
      teamId,
    }),
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || "The chart could not be added to the dashboard");
  }
  return data.chartPreview;
}

export async function promoteAiSession(teamId, sessionId) {
  const response = await request(`/ai/sessions/${sessionId}/promote`, {
    headers: { "Content-Type": "application/json" },
    method: "POST",
    body: JSON.stringify({ teamId }),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || "This chat could not be saved");
  }
  return response.json();
}

export async function getAiConnectionSetup({ teamId, conversationId, providerId, create = false }) {
  const payload = { teamId, conversationId, providerId };
  const query = create ? "" : `?${new URLSearchParams(payload)}`;
  const response = await request(`/ai/connections/setup${query}`, {
    method: create ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
    },
    ...(create ? { body: JSON.stringify(payload) } : {}),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "The connection could not be prepared. Try again.");
  return data;
}

export async function deleteAiConversation(conversationId, teamId) {
  const url = `/ai/conversations/${conversationId}?teamId=${teamId}`;
  const response = await request(url, {
    method: "DELETE"
  });

  if (!response.ok) {
    throw new Error("Failed to delete conversation");
  }

  return response.json();
}

export async function getAiUsage(teamId, startDate, endDate) {
  const params = new URLSearchParams();
  if (startDate) {
    params.set("startDate", startDate);
  }
  if (endDate) {
    params.set("endDate", endDate);
  }
  const response = await request(`/ai/usage/${teamId}${params.size ? `?${params}` : ""}`, { method: "GET" });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || "Failed to fetch AI usage");
  }

  return response.json();
}
