import { PrismaClient } from '@prisma/client';
import { Document } from '@langchain/core/documents';

const prisma = new PrismaClient();

const STOP_WORDS = new Set([
  'the', 'is', 'are', 'a', 'an', 'of', 'to', 'in', 'for', 'on', 'with',
  'and', 'or', 'what', 'which', 'who', 'show', 'me', 'tell', 'about', 'how'
]);

const normalizeToken = (token) =>
  token.length > 3 && token.endsWith('s') ? token.slice(0, -1) : token;

const tokenize = (text) =>
  (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9_ -]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 1 && !STOP_WORDS.has(token))
    .map(normalizeToken);

const scoreDocument = (queryTokens, docText) => {
  if (queryTokens.length === 0) return 1;
  const lower = docText.toLowerCase();
  let score = 0;
  for (const token of queryTokens) {
    if (lower.includes(token)) {
      score += 1;
    }
  }
  return score;
};

/**
 * Load live workspace records from SQLite via Prisma, convert them into LangChain
 * Documents, and retrieve the most relevant context for the user's query (RAG).
 */
export async function retrieveWorkspaceContext(query, topK = 10) {
  const [projects, tasks, projectRequests, users, conversations] = await Promise.all([
    prisma.project.findMany({ orderBy: { updatedAt: 'desc' } }),
    prisma.task.findMany({
      include: { workUpdates: { orderBy: { timestamp: 'desc' }, take: 3 } },
      orderBy: { updatedAt: 'desc' }
    }),
    prisma.projectRequest.findMany({ orderBy: { submittedDate: 'desc' } }),
    prisma.user.findMany({
      select: { id: true, name: true, email: true, role: true, status: true },
      orderBy: { name: 'asc' }
    }),
    prisma.conversation.findMany({
      include: { messages: { orderBy: { timestamp: 'desc' }, take: 3 } },
      orderBy: { lastMessageTime: 'desc' },
      take: 10
    })
  ]);

  const docs = [];

  for (const p of projects) {
    docs.push(
      new Document({
        pageContent: [
          `Project: ${p.name}`,
          `ID: ${p.id}`,
          `Status: ${p.status}`,
          `Progress: ${p.overallProgress}%`,
          `Client: ${p.clientName}`,
          `Deadline: ${p.expectedDelivery}`,
          `Budget: ${p.budget || 'N/A'}`,
          `Latest Update: ${p.latestUpdate || 'None'}`,
          `Description: ${p.description}`
        ].join(' | '),
        metadata: { sourceType: 'Project', label: `Project: ${p.name}` }
      })
    );
  }

  for (const t of tasks) {
    const updatesSummary = (t.workUpdates || [])
      .map((u) => `${u.developerName} (${u.progressAtTime}%): ${u.message}`)
      .join('; ');
    const completionTag = t.status === 'COMPLETED' || (t.progress || 0) >= 100 ? 'Complete' : 'Incomplete';
    docs.push(
      new Document({
        pageContent: [
          `Task: ${t.title}`,
          `Project: ${t.projectName}`,
          `Assigned Developer: ${t.assignedDeveloperName || 'Unassigned'}`,
          `Priority: ${t.priority}`,
          `Status: ${t.status} (${completionTag})`,
          `Progress: ${t.progress}%`,
          `Review: ${t.reviewStatus}`,
          `Due Date: ${t.dueDate}`,
          updatesSummary ? `Work Updates: ${updatesSummary}` : ''
        ]
          .filter(Boolean)
          .join(' | '),
        metadata: { sourceType: 'Task', label: `Task: ${t.title}` }
      })
    );
  }

  for (const r of projectRequests) {
    docs.push(
      new Document({
        pageContent: [
          `Project Request: ${r.projectName}`,
          `Client: ${r.clientName}`,
          `Status: ${r.status}`,
          `Budget: ${r.budget || 'N/A'}`,
          `Deadline: ${r.expectedDeadline}`,
          `Description: ${r.description}`
        ].join(' | '),
        metadata: { sourceType: 'Request', label: `Request: ${r.projectName}` }
      })
    );
  }

  for (const u of users) {
    const assignedCount = tasks.filter(
      (t) => t.assignedDeveloperId === u.id && t.status !== 'COMPLETED'
    ).length;
    docs.push(
      new Document({
        pageContent: `User: ${u.name} | Role: ${u.role} | Email: ${u.email} | Active Tasks: ${assignedCount}`,
        metadata: { sourceType: 'User', label: `${u.role}: ${u.name}` }
      })
    );
  }

  for (const c of conversations) {
    const msgSummary = (c.messages || [])
      .map((m) => `${m.senderName}: ${m.text || '[Attachment]'}`)
      .join(' / ');
    if (msgSummary) {
      docs.push(
        new Document({
          pageContent: `Conversation with ${c.clientName} | Recent Messages: ${msgSummary}`,
          metadata: { sourceType: 'Message', label: `Chat: ${c.clientName}` }
        })
      );
    }
  }

  const queryTokens = tokenize(query);
  const ranked = docs
    .map((doc) => ({ doc, score: scoreDocument(queryTokens, doc.pageContent) }))
    .sort((a, b) => b.score - a.score);

  const matched = ranked.filter((item) => item.score > 0).slice(0, topK).map((item) => item.doc);
  const selectedDocs = matched.length > 0 ? matched : docs.slice(0, topK);

  const sourceCounts = new Map();
  for (const d of selectedDocs) {
    const key = d.metadata?.sourceType || 'Record';
    sourceCounts.set(key, (sourceCounts.get(key) || 0) + 1);
  }
  const sources = Array.from(sourceCounts.entries()).map(
    ([type, count]) => `${count} ${type}${count > 1 ? 's' : ''}`
  );

  const contextText = selectedDocs.map((d, i) => `[${i + 1}] ${d.pageContent}`).join('\n');

  return {
    docs: selectedDocs,
    sources,
    contextText,
    snapshot: { projects, tasks, projectRequests, users }
  };
}
