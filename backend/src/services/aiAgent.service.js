import crypto from 'crypto';
import { Command, adminAgentGraph } from '../ai/agentGraph.js';

/**
 * Start or continue an Admin Ask AI thread via LangGraph.
 * Returns { reply, threadId, sources, pendingApproval }.
 */
export const chat = async ({ message, threadId, adminUser, io }) => {
  const resolvedThreadId = threadId || `admin-ai-${crypto.randomUUID()}`;

  const result = await adminAgentGraph.invoke(
    {
      userMessage: message,
      adminUser,
      pendingApproval: null,
      approvalDecision: null,
      reply: '',
      sources: []
    },
    {
      configurable: {
        thread_id: resolvedThreadId,
        io
      }
    }
  );

  const interrupted = Array.isArray(result.__interrupt__) ? result.__interrupt__[0]?.value : null;

  return {
    reply: result.reply || 'Please review and confirm the proposed action.',
    threadId: resolvedThreadId,
    sources: result.sources || [],
    pendingApproval: interrupted || null
  };
};

/**
 * Resume a paused Human-in-the-Loop LangGraph execution with Admin's decision.
 */
export const approve = async ({ threadId, decision, updatedPayload, io }) => {
  const result = await adminAgentGraph.invoke(
    new Command({
      resume: { decision, updatedPayload }
    }),
    {
      configurable: {
        thread_id: threadId,
        io
      }
    }
  );

  return {
    reply: result.reply || 'Done.',
    threadId
  };
};
