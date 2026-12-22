import { Annotation, Command, END, MemorySaver, START, StateGraph, interrupt } from '@langchain/langgraph';
import { z } from 'zod';
import { createChatModel } from './llmFactory.js';
import { retrieveWorkspaceContext } from './ragRetriever.js';
import * as taskService from '../services/task.service.js';
import * as messageService from '../services/message.service.js';

const AgentDecisionSchema = z.object({
  intent: z.enum(['QA', 'CREATE_TASK', 'SEND_MESSAGE']),
  reply: z.string().describe('Helpful response grounded in the retrieved workspace records.'),
  taskDraft: z
    .object({
      title: z.string(),
      description: z.string().optional(),
      projectId: z.string(),
      assignedDeveloperId: z.string(),
      priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']),
      dueDate: z.string()
    })
    .nullable()
    .optional(),
  messageDraft: z
    .object({
      recipientId: z.string(),
      text: z.string()
    })
    .nullable()
    .optional()
});

const AgentState = Annotation.Root({
  userMessage: Annotation(),
  adminUser: Annotation(),
  contextText: Annotation(),
  sources: Annotation(),
  snapshot: Annotation(),
  reply: Annotation(),
  pendingApproval: Annotation(),
  approvalDecision: Annotation()
});

const PRIORITIES = ['URGENT', 'HIGH', 'MEDIUM', 'LOW'];

const extractQuotedTitle = (text) => {
  const match = text.match(/['"]([^'"]+)['"]/);
  if (match?.[1]) return match[1].trim();
  const afterTask = text.match(/(?:task\s+(?:called|titled)|task|called|titled)\s+([a-zA-Z0-9 _-]+?)(?:\s+(?:for|on|to|with|due|$))/i);
  return afterTask?.[1]?.trim() || 'Follow-up Engineering Task';
};

const findByName = (text, list) => {
  const lower = (text || '').toLowerCase();
  return list.find((item) => item?.name && lower.includes(item.name.toLowerCase())) || list[0] || null;
};

const buildDeterministicPlan = (userMessage, snapshot, sources) => {
  const lower = userMessage.toLowerCase();
  const projects = snapshot?.projects || [];
  const tasks = snapshot?.tasks || [];
  const projectRequests = snapshot?.projectRequests || [];
  const users = snapshot?.users || [];
  const developers = users.filter((u) => u.role === 'DEVELOPER');
  const recipients = users.filter((u) => u.role !== 'ADMIN');

  if (/\b(create|add|assign|make)\b.*\btask\b/i.test(userMessage)) {
    const project = findByName(userMessage, projects);
    const developer = findByName(userMessage, developers);
    const priority = PRIORITIES.find((p) => userMessage.toUpperCase().includes(p)) || 'MEDIUM';
    const dueDate = new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0];

    return {
      reply: 'I prepared this task draft based on your workspace data. Please review and approve before I save it.',
      sources,
      pendingApproval: {
        actionType: 'CREATE_TASK',
        payload: {
          title: extractQuotedTitle(userMessage),
          description: `Created via Ask AI from prompt: "${userMessage}"`,
          projectId: project?.id || '',
          projectName: project?.name || '',
          assignedDeveloperId: developer?.id || '',
          assignedDeveloperName: developer?.name || '',
          priority,
          dueDate
        }
      }
    };
  }

  if (/\b(send|message|notify|tell|update)\b/i.test(userMessage) && recipients.length > 0) {
    const recipient = findByName(userMessage, recipients);
    const sayingMatch = userMessage.match(/(?:saying|that|:)\s*(.+)$/i);
    const text =
      sayingMatch?.[1]?.trim() ||
      'Hi! Sharing a quick status update—your project is progressing on schedule.';

    return {
      reply: 'I drafted this message. Approve to send it now, or edit the text first.',
      sources,
      pendingApproval: {
        actionType: 'SEND_MESSAGE',
        payload: {
          recipientId: recipient?.id || '',
          recipientName: recipient?.name || 'Recipient',
          text
        }
      }
    };
  }

  if (lower.includes('task') || lower.includes('incomplete') || lower.includes('pending') || lower.includes('developer')) {
    const incomplete = tasks.filter((t) => t.status !== 'COMPLETED' && (t.progress || 0) < 100);
    const lines = incomplete.slice(0, 6).map(
      (t) => `• ${t.title} (${t.projectName}) — ${t.assignedDeveloperName || 'Unassigned'}, ${t.progress || 0}%`
    );
    return {
      reply:
        incomplete.length > 0
          ? `There are ${incomplete.length} incomplete task(s):\n${lines.join('\n')}`
          : 'All tasks are currently completed (100%).',
      sources,
      pendingApproval: null
    };
  }

  if (lower.includes('request')) {
    const pending = projectRequests.filter((r) => r.status === 'PENDING');
    const lines = pending.slice(0, 6).map((r) => `• ${r.projectName} — by ${r.clientName}`);
    return {
      reply:
        pending.length > 0
          ? `There are ${pending.length} pending project request(s):\n${lines.join('\n')}`
          : 'There are currently no pending project requests.',
      sources,
      pendingApproval: null
    };
  }

  const lines = projects.slice(0, 6).map((p) => `• ${p.name} — ${p.overallProgress || 0}% (${p.status})`);
  return {
    reply:
      projects.length > 0
        ? `Here is the live overview across ${projects.length} project(s):\n${lines.join('\n')}`
        : 'No projects found in the database yet.',
    sources,
    pendingApproval: null
  };
};

async function retrieveNode(state) {
  const { contextText, sources, snapshot } = await retrieveWorkspaceContext(state.userMessage);
  return { contextText, sources, snapshot };
}

async function planOrAnswerNode(state) {
  const model = createChatModel();
  const snapshot = state.snapshot || { projects: [], tasks: [], projectRequests: [], users: [] };

  if (!model) {
    return buildDeterministicPlan(state.userMessage, snapshot, state.sources || []);
  }

  const projectsList = snapshot.projects.map((p) => `${p.id}: ${p.name}`).join('\n') || 'None';
  const devsList = snapshot.users
    .filter((u) => u.role === 'DEVELOPER')
    .map((u) => `${u.id}: ${u.name}`)
    .join('\n') || 'None';
  const recipientsList = snapshot.users
    .filter((u) => u.role !== 'ADMIN')
    .map((u) => `${u.id}: ${u.name} (${u.role})`)
    .join('\n') || 'None';
  const defaultDue = new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0];

  const systemPrompt = [
    'You are the Admin AI Assistant for a Client-Company Management Platform.',
    'Use ONLY the retrieved RAG context below to answer questions accurately.',
    'If the Admin asks to create/assign a task, set intent="CREATE_TASK" and populate taskDraft using valid projectId and assignedDeveloperId from the lists below.',
    'If the Admin asks to send a message to a client or developer, set intent="SEND_MESSAGE" and populate messageDraft using a valid recipientId.',
    `Default dueDate if unspecified: ${defaultDue}.`,
    '',
    'Valid Projects:',
    projectsList,
    '',
    'Valid Developers:',
    devsList,
    '',
    'Valid Message Recipients:',
    recipientsList,
    '',
    'Retrieved Workspace Context (RAG):',
    state.contextText || 'No records available.'
  ].join('\n');

  try {
    const structuredModel = model.withStructuredOutput(AgentDecisionSchema);
    const decision = await structuredModel.invoke([
      { role: 'system', content: systemPrompt },
      { role: 'user', content: state.userMessage }
    ]);

    if (decision.intent === 'CREATE_TASK' && decision.taskDraft) {
      const project =
        snapshot.projects.find((p) => p.id === decision.taskDraft.projectId) ||
        snapshot.projects[0];
      const developer =
        snapshot.users.find((u) => u.id === decision.taskDraft.assignedDeveloperId) ||
        snapshot.users.find((u) => u.role === 'DEVELOPER');

      return {
        reply: decision.reply,
        sources: state.sources || [],
        pendingApproval: {
          actionType: 'CREATE_TASK',
          payload: {
            title: decision.taskDraft.title,
            description: decision.taskDraft.description || `Created via Ask AI: "${state.userMessage}"`,
            projectId: project?.id || '',
            projectName: project?.name || '',
            assignedDeveloperId: developer?.id || '',
            assignedDeveloperName: developer?.name || '',
            priority: decision.taskDraft.priority || 'MEDIUM',
            dueDate: decision.taskDraft.dueDate || defaultDue
          }
        }
      };
    }

    if (decision.intent === 'SEND_MESSAGE' && decision.messageDraft) {
      const recipient =
        snapshot.users.find((u) => u.id === decision.messageDraft.recipientId) ||
        snapshot.users.find((u) => u.role !== 'ADMIN');

      return {
        reply: decision.reply,
        sources: state.sources || [],
        pendingApproval: {
          actionType: 'SEND_MESSAGE',
          payload: {
            recipientId: recipient?.id || '',
            recipientName: recipient?.name || 'Recipient',
            text: decision.messageDraft.text
          }
        }
      };
    }

    return {
      reply: decision.reply,
      sources: state.sources || [],
      pendingApproval: null
    };
  } catch (err) {
    console.warn('LLM call failed, falling back to deterministic RAG response:', err.message);
    return buildDeterministicPlan(state.userMessage, snapshot, state.sources || []);
  }
}

function humanApprovalNode(state) {
  const decision = interrupt(state.pendingApproval);
  return { approvalDecision: decision };
}

async function executeActionNode(state, config) {
  const { decision, updatedPayload } = state.approvalDecision || {};
  if (decision !== 'approve') {
    return {
      reply: 'Action cancelled. Nothing was modified.',
      pendingApproval: null
    };
  }

  const pending = state.pendingApproval;
  const payload = { ...(pending?.payload || {}), ...(updatedPayload || {}) };

  if (pending?.actionType === 'CREATE_TASK') {
    const created = await taskService.createTask({
      title: payload.title,
      description: payload.description || '',
      projectId: payload.projectId,
      projectName: payload.projectName || '',
      assignedDeveloperId: payload.assignedDeveloperId,
      assignedDeveloperName: payload.assignedDeveloperName || '',
      priority: payload.priority || 'MEDIUM',
      dueDate: payload.dueDate,
      initialProgress: 0
    });

    return {
      reply: `Task "${created.title}" created and assigned to ${created.assignedDeveloperName || 'developer'}.`,
      pendingApproval: null
    };
  }

  if (pending?.actionType === 'SEND_MESSAGE') {
    const adminUser = state.adminUser;
    const conversation = await messageService.getOrCreateConversation(
      payload.recipientId,
      adminUser.id
    );
    const io = config?.configurable?.io || null;
    await messageService.sendMessage(
      conversation.id,
      adminUser.id,
      adminUser.name || 'Admin',
      adminUser.role || 'ADMIN',
      (payload.text || '').trim(),
      io
    );

    return {
      reply: `Message sent to ${payload.recipientName || conversation.clientName}.`,
      pendingApproval: null
    };
  }

  return {
    reply: 'No executable action found.',
    pendingApproval: null
  };
}

const routeAfterPlan = (state) => (state.pendingApproval ? 'humanApproval' : END);

const workflow = new StateGraph(AgentState)
  .addNode('retrieve', retrieveNode)
  .addNode('planOrAnswer', planOrAnswerNode)
  .addNode('humanApproval', humanApprovalNode)
  .addNode('executeAction', executeActionNode)
  .addEdge(START, 'retrieve')
  .addEdge('retrieve', 'planOrAnswer')
  .addConditionalEdges('planOrAnswer', routeAfterPlan, {
    humanApproval: 'humanApproval',
    [END]: END
  })
  .addEdge('humanApproval', 'executeAction')
  .addEdge('executeAction', END);

export const agentCheckpointer = new MemorySaver();
export const adminAgentGraph = workflow.compile({ checkpointer: agentCheckpointer });
export { Command };
