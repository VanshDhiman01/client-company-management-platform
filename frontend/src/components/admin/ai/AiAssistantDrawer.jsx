import React, { useState, useRef, useEffect } from 'react';
import { Sparkles, X, Send, Trash2 } from 'lucide-react';
import { useApp } from '../../../context/AppContext';
import { aiAgentService } from '../../../services/aiAgentService';
import { buildPreviewAgentReply, executePreviewApproval } from '../../../services/aiAgentPreview';
import { AiApprovalCard } from './AiApprovalCard';

const STARTER_PROMPTS = [
  'Which tasks are incomplete?',
  'Show project progress summary',
  "Create a high-priority task 'Fix navbar' for developer 1",
  'Send a status update to client 1'
];

/**
 * Floating "Ask AI" button and slide-over chat drawer for the Admin portal.
 * Supports RAG Q&A over workspace records and Human-in-the-Loop action approval.
 */
export const AiAssistantDrawer = () => {
  const { projects, tasks, projectRequests, users, createTask, fetchTasks, fetchProjects } = useApp();
  const [isOpen, setIsOpen] = useState(false);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState([]);
  const [threadId, setThreadId] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [submittingMessageId, setSubmittingMessageId] = useState(null);
  const [isPreviewMode, setIsPreviewMode] = useState(false);
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isOpen]);

  const sendMessage = async (promptText) => {
    const trimmed = (promptText ?? input).trim();
    if (!trimmed || isLoading) return;

    const userEntry = {
      id: `user-${Date.now()}`,
      role: 'user',
      text: trimmed
    };

    setMessages((prev) => [...prev, userEntry]);
    if (!promptText) setInput('');
    setIsLoading(true);

    try {
      let response;
      try {
        response = await aiAgentService.sendPrompt({ message: trimmed, threadId });
        setIsPreviewMode(false);
      } catch (err) {
        if (err.status === 404 || err.message?.includes('Failed to fetch')) {
          response = buildPreviewAgentReply(trimmed, { projects, tasks, projectRequests, users });
          setIsPreviewMode(true);
        } else {
          throw err;
        }
      }

      if (response.threadId) {
        setThreadId(response.threadId);
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `assistant-${Date.now()}`,
          role: 'assistant',
          text: response.reply,
          sources: response.sources || [],
          pendingApproval: response.pendingApproval || null,
          approvalStatus: response.pendingApproval ? 'pending' : null,
          isPreview: Boolean(response.isPreview)
        }
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `assistant-err-${Date.now()}`,
          role: 'assistant',
          text: err.message || 'Unable to process request right now.'
        }
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleResolveApproval = async (msg, decision, updatedPayload) => {
    setSubmittingMessageId(msg.id);

    try {
      let confirmationText = '';

      if (decision === 'cancel') {
        if (!msg.isPreview) {
          await aiAgentService.resolveApproval({
            threadId,
            decision: 'cancel',
            updatedPayload
          });
        }
        confirmationText = 'Action cancelled. Nothing was modified.';
      } else if (msg.isPreview) {
        confirmationText = await executePreviewApproval(
          msg.pendingApproval.actionType,
          updatedPayload,
          { createTask }
        );
      } else {
        const res = await aiAgentService.resolveApproval({
          threadId,
          decision: 'approve',
          updatedPayload
        });
        if (msg.pendingApproval?.actionType === 'CREATE_TASK') {
          await Promise.all([fetchTasks?.(), fetchProjects?.()]);
        }
        confirmationText = res.reply || 'Action approved and completed.';
      }

      setMessages((prev) => [
        ...prev.map((m) =>
          m.id === msg.id
            ? { ...m, approvalStatus: decision === 'approve' ? 'approved' : 'cancelled' }
            : m
        ),
        {
          id: `assistant-res-${Date.now()}`,
          role: 'assistant',
          text: confirmationText
        }
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `assistant-err-${Date.now()}`,
          role: 'assistant',
          text: err.message || 'Failed to complete approved action.'
        }
      ]);
    } finally {
      setSubmittingMessageId(null);
    }
  };

  const handleClear = () => {
    setMessages([]);
    setThreadId(null);
  };

  return (
    <>
      {/* Floating Ask AI Trigger Button */}
      {!isOpen && (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          className="fixed bottom-6 right-6 z-40 inline-flex items-center gap-2 px-4 py-3 rounded-2xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold shadow-lg shadow-violet-600/25 transition-all cursor-pointer"
        >
          <Sparkles className="w-4 h-4" />
          <span>Ask AI</span>
        </button>
      )}

      {/* Slide-over Chat Drawer */}
      {isOpen && (
        <div className="fixed bottom-4 right-4 z-50 w-[calc(100vw-2rem)] sm:w-[420px] h-[580px] max-h-[calc(100vh-2rem)] bg-white rounded-3xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
          {/* Header */}
          <div className="px-5 py-4 border-b border-slate-200 bg-slate-900 text-white flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-violet-600 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4 text-white" />
              </div>
              <div>
                <h2 className="text-sm font-bold leading-tight">Ask AI</h2>
                {isPreviewMode && (
                  <span className="text-[10px] text-amber-300 font-medium">
                    UI Preview Mode
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1">
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={handleClear}
                  title="Clear chat"
                  className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                title="Close"
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Conversation Feed */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/50">
            {messages.length === 0 ? (
              <div className="space-y-4 py-4">
                <div className="p-4 rounded-2xl bg-white border border-slate-200 text-xs text-slate-600 leading-relaxed">
                  Ask about projects, tasks, or requests—or tell me to create a task or send a message (I will ask for approval first).
                </div>

                <div className="space-y-2">
                  <p className="text-[11px] font-semibold text-slate-500 px-1">Try asking:</p>
                  <div className="flex flex-col gap-1.5">
                    {STARTER_PROMPTS.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => sendMessage(prompt)}
                        className="text-left px-3.5 py-2 rounded-xl bg-white hover:bg-violet-50 border border-slate-200 hover:border-violet-200 text-xs text-slate-700 hover:text-violet-800 transition-colors cursor-pointer"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-line ${
                        isUser
                          ? 'bg-violet-600 text-white rounded-tr-xs'
                          : 'bg-white text-slate-800 border border-slate-200 rounded-tl-xs shadow-2xs'
                      }`}
                    >
                      {msg.text}

                      {msg.pendingApproval && (
                        <AiApprovalCard
                          approval={msg.pendingApproval}
                          status={msg.approvalStatus}
                          projects={projects}
                          users={users}
                          isSubmitting={submittingMessageId === msg.id}
                          onApprove={(updated) => handleResolveApproval(msg, 'approve', updated)}
                          onCancel={() => handleResolveApproval(msg, 'cancel', msg.pendingApproval.payload)}
                        />
                      )}
                    </div>
                  </div>
                );
              })
            )}

            {isLoading && (
              <div className="flex items-start">
                <div className="px-3.5 py-2.5 rounded-2xl rounded-tl-xs bg-white border border-slate-200 text-xs text-slate-500">
                  Thinking...
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {/* Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="p-3 border-t border-slate-200 bg-white flex items-center gap-2 shrink-0"
          >
            <input
              type="text"
              placeholder="Ask a question or give a command..."
              value={input}
              onChange={(e) => setInput(e.target.value)}
              className="flex-1 px-3.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-violet-500 focus:outline-hidden"
            />
            <button
              type="submit"
              disabled={!input.trim() || isLoading}
              className="p-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white disabled:opacity-50 cursor-pointer transition-colors"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}
    </>
  );
};
