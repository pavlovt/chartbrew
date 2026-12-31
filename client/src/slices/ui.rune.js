import { $state } from "@re-runes/react";

// Load initial sidebar state from localStorage
const getInitialSidebarState = () => {
  if (typeof window === "undefined") return false;
  try {
    const stored = window.localStorage.getItem("_cb_sidebar_state");
    if (stored !== null) {
      return stored === "true";
    }
  } catch (error) {
    console.error("Error reading sidebar state from localStorage:", error);
  }
  return false; // Default to expanded (not collapsed)
};

const ui = $state({
  activeAiConversation: null,
  inlineAiConversationKey: null,
  aiModalOpen: false,
  aiModalConversationId: null,
  feedbackModalOpen: false,
  sidebarCollapsed: getInitialSidebarState(),
});

const saveSidebarState = () => {
  try {
    window.localStorage.setItem("_cb_sidebar_state", String(ui.sidebarCollapsed));
  } catch (error) {
    console.error("Error saving sidebar state to localStorage:", error);
  }
};

// The conversation that the modal opens with: the active one, unless it belongs to a chart.
const modalConversationId = () => (ui.activeAiConversation?.studio_chart_id === null ? ui.activeAiConversation.id : null) || null;

export function setActiveAiConversation(conversation) {
  ui.activeAiConversation = conversation;
}

export function updateActiveAiConversation(changes) {
  if (ui.activeAiConversation?.key !== changes.key) return;
  Object.assign(ui.activeAiConversation, changes);
}

export function dismissAiConversation(key) {
  if (!key || ui.activeAiConversation?.key === key) {
    ui.activeAiConversation = null;
  }
}

export function setInlineAiConversationKey(key) {
  ui.inlineAiConversationKey = key;
}

export function clearInlineAiConversationKey(key) {
  if (ui.inlineAiConversationKey === key) ui.inlineAiConversationKey = null;
}

export function showAiModal(options) {
  ui.aiModalOpen = true;
  ui.aiModalConversationId = options?.conversationId || modalConversationId();
}

export function hideAiModal() {
  ui.aiModalOpen = false;
  ui.aiModalConversationId = null;
}

export function toggleAiModal() {
  ui.aiModalOpen = !ui.aiModalOpen;
  ui.aiModalConversationId = ui.aiModalOpen ? modalConversationId() : null;
}

export function clearAiModalConversationId() {
  ui.aiModalConversationId = null;
}

export function showFeedbackModal() {
  ui.feedbackModalOpen = true;
}

export function hideFeedbackModal() {
  ui.feedbackModalOpen = false;
}

export function toggleFeedbackModal() {
  ui.feedbackModalOpen = !ui.feedbackModalOpen;
}

export function setSidebarCollapsed(collapsed) {
  ui.sidebarCollapsed = collapsed;
  saveSidebarState();
}

export function toggleSidebar() {
  ui.sidebarCollapsed = !ui.sidebarCollapsed;
  saveSidebarState();
}

export const selectAiModalOpen = () => ui.aiModalOpen;
export const selectActiveAiConversation = () => ui.activeAiConversation;
export const selectInlineAiConversationKey = () => ui.inlineAiConversationKey;
export const selectAiModalConversationId = () => ui.aiModalConversationId;
export const selectFeedbackModalOpen = () => ui.feedbackModalOpen;
export const selectSidebarCollapsed = () => ui.sidebarCollapsed;
