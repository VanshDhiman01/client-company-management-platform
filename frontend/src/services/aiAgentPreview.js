import { messageService } from './messageService';

const PRIORITIES = ['URGENT', 'HIGH', 'MEDIUM', 'LOW'];

const extractQuotedTitle = (text) => {
  const match = text.match(/['"]([^'"]+)['"]/);
  if (match?.[1]) return match[1].trim();
  const afterTask = text.match(/(?:task\s+(?:called|titled)|task|called|titled)\s+([a-zA-Z0-9 _-]+?)(?:\s+(?:for|on|to|with|due|$))/i);
  return afterTask?.[1]?.trim() || 'Follow-up Engineering Task';
};

const findMatchingUser = (text, list) => {
  const lower = text.toLowerCase();
  return list.find((u) => u?.name && lower.includes(u.name.toLowerCase())) || list[0] || null;
};

const findMatchingProject = (text, projects) => {
  const lower = text.toLowerCase();
  return projects.find((p) => p?.name && lower.includes(p.name.toLowerCase())) || projects[0] || null;
};

const detectPriority = (text) => {
  const upper = text.toUpperCase();
  return PRIORITIES.find((p) => upper.includes(p)) || 'MEDIUM';
};

/**
 * Local UI preview responder used only when the /api/ai/agent/* backend endpoints
 * are not mounted yet (404), so the Ask AI UI & HITL cards can be tested immediately.
 */
export function buildPreviewAgentReply(prompt, { projects = [], tasks = [], projectRequests = [], users = [] }) {
  const lower = prompt.toLowerCase();
  const developers = users.filter((u) => u.role === 'DEVELOPER');
  const clients = users.filter((u) => u.role === 'CLIENT');

  // 1. Detect Create Task action intent -> return HITL approval request
  if (/\b(create|add|assign|make)\b.*\btask\b/i.test(prompt)) {
    const project = findMatchingProject(prompt, projects);
    const developer = findMatchingUser(prompt, developers);
    const title = extractQuotedTitle(prompt);
    const priority = detectPriority(prompt);
    const defaultDue = new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0];

    return {
      isPreview: true,
      threadId: `preview-${Date.now()}`,
      reply: 'I prepared this task draft based on your request. Please review and approve before I save it.',
      sources: [
        ...(project ? [`Project: ${project.name}`] : []),
        ...(developer ? [`Developer: ${developer.name}`] : [])
      ],
      pendingApproval: {
        actionType: 'CREATE_TASK',
        payload: {
          title,
          description: `Created via Ask AI from prompt: "${prompt}"`,
          projectId: project?.id || '',
          projectName: project?.name || 'Unassigned Project',
          assignedDeveloperId: developer?.id || '',
          assignedDeveloperName: developer?.name || 'Unassigned',
          priority,
          dueDate: defaultDue
        }
      }
    };
  }

  // 2. Detect Send Message action intent -> return HITL approval request
  if (/\b(send|message|notify|tell|update)\b/i.test(prompt) && (clients.length > 0 || developers.length > 0)) {
    const recipients = users.filter((u) => u.role !== 'ADMIN');
    const recipient = findMatchingUser(prompt, recipients);
    const sayingMatch = prompt.match(/(?:saying|that|:)\s*(.+)$/i);
    const messageBody =
      sayingMatch?.[1]?.trim() ||
      'Hi! Sharing a quick status update—your project is progressing on schedule.';

    return {
      isPreview: true,
      threadId: `preview-${Date.now()}`,
      reply: 'I drafted this message. Approve to send it now, or edit the text first.',
      sources: recipient ? [`User: ${recipient.name}`] : [],
      pendingApproval: {
        actionType: 'SEND_MESSAGE',
        payload: {
          recipientId: recipient?.id || '',
          recipientName: recipient?.name || 'Recipient',
          text: messageBody
        }
      }
    };
  }

  // 3. Question / RAG-style lookup over live AppContext data
  if (lower.includes('task') || lower.includes('incomplete') || lower.includes('pending') || lower.includes('developer')) {
    const incomplete = tasks.filter((t) => t.status !== 'Completed' && (t.progress || 0) < 100);
    const summaryLines = incomplete.slice(0, 5).map(
      (t) => `• ${t.title} (${t.projectName || 'Project'}) — ${t.assignedDeveloperName || 'Unassigned'}, ${t.progress || 0}%`
    );

    return {
      isPreview: true,
      threadId: `preview-${Date.now()}`,
      reply:
        incomplete.length > 0
          ? `There are ${incomplete.length} incomplete task(s):\n${summaryLines.join('\n')}`
          : 'All tasks are currently completed (100%).',
      sources: [`${tasks.length} Tasks`]
    };
  }

  if (lower.includes('request')) {
    const pending = projectRequests.filter((r) => r.status === 'Pending');
    const lines = pending.slice(0, 5).map((r) => `• ${r.projectName} — by ${r.clientName}`);
    return {
      isPreview: true,
      threadId: `preview-${Date.now()}`,
      reply:
        pending.length > 0
          ? `There are ${pending.length} pending project request(s):\n${lines.join('\n')}`
          : 'There are currently no pending project requests.',
      sources: [`${projectRequests.length} Requests`]
    };
  }

  const projectLines = projects
    .slice(0, 5)
    .map((p) => `• ${p.name} — ${p.overallProgress || 0}% (${p.status})`);

  return {
    isPreview: true,
    threadId: `preview-${Date.now()}`,
    reply:
      projects.length > 0
        ? `Here is the live overview across ${projects.length} project(s):\n${projectLines.join('\n')}`
        : 'No projects found in the workspace yet.',
    sources: [`${projects.length} Projects`, `${tasks.length} Tasks`]
  };
}

/**
 * Execute an approved preview action against the real Express/Prisma backend services.
 */
export async function executePreviewApproval(actionType, payload, { createTask }) {
  if (actionType === 'CREATE_TASK') {
    await createTask({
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
    return `Task "${payload.title}" created and assigned to ${payload.assignedDeveloperName || 'developer'}.`;
  }

  if (actionType === 'SEND_MESSAGE') {
    const convRes = await messageService.getOrCreateConversation(payload.recipientId);
    const convId = convRes?.conversation?.id;
    if (!convId) {
      throw new Error('Could not open conversation for recipient.');
    }
    await messageService.sendMessage(convId, payload.text);
    return `Message sent to ${payload.recipientName}.`;
  }

  throw new Error(`Unsupported action type: ${actionType}`);
}
