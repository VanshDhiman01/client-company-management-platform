import { apiRequest } from './apiClient';

/**
 * AI Agent Service
 * Connects the Admin Ask AI drawer to the LangGraph / RAG backend endpoints.
 */
export const aiAgentService = {
  /**
   * Send a natural-language prompt to the agent.
   * Returns { reply, threadId, sources?, pendingApproval? }.
   */
  async sendPrompt({ message, threadId }) {
    return apiRequest('/ai/agent/chat', {
      method: 'POST',
      body: JSON.stringify({ message, threadId })
    });
  },

  /**
   * Resume a paused Human-in-the-Loop (HITL) graph execution after Admin review.
   * decision: 'approve' | 'cancel'
   */
  async resolveApproval({ threadId, decision, updatedPayload }) {
    return apiRequest('/ai/agent/approve', {
      method: 'POST',
      body: JSON.stringify({ threadId, decision, updatedPayload })
    });
  }
};
