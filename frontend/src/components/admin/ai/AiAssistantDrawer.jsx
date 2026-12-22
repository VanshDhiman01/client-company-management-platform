import React, { useState, useRef, useEffect } from 'react';
import { Sparkles, X, Send, Trash2, Bot } from 'lucide-react';
import { useApp } from '../../../context/AppContext';
import { aiAgentService } from '../../../services/aiAgentService';
import { buildPreviewAgentReply, executePreviewApproval } from '../../../services/aiAgentPreview';
import { AiApprovalCard } from './AiApprovalCard';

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
          className="fixed bottom-6 right-6 z-40 group p-[1.5px] rounded-full bg-gradient-to-r from-blue-500 via-indigo-500 to-fuchsia-500 shadow-xl shadow-blue-600/25 hover:shadow-fuchsia-500/30 hover:scale-[1.03] active:scale-[0.98] transition-all cursor-pointer"
        >
          <span className="flex items-center gap-2.5 px-5 py-2.5 rounded-full bg-slate-950 text-white text-xs font-semibold">
            <Sparkles className="w-4 h-4 text-blue-400 group-hover:text-fuchsia-400 transition-colors" />
            <span>Ask AI</span>
          </span>
        </button>
      )}

      {/* Dark Glass AI Copilot Drawer */}
      {isOpen && (
        <div className="fixed bottom-4 right-4 z-50 w-[calc(100vw-2rem)] sm:w-[420px] h-[580px] max-h-[calc(100vh-2rem)] bg-slate-950 text-slate-100 rounded-3xl border border-slate-800 shadow-2xl shadow-black/40 flex flex-col overflow-hidden">
          {/* Header */}
          <div className="px-5 py-3.5 bg-slate-900/95 border-b border-slate-800 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-blue-500 via-indigo-500 to-fuchsia-500 flex items-center justify-center shadow-lg shadow-blue-500/25 shrink-0">
                <Bot className="w-5 h-5 text-white" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-bold tracking-tight text-white">Ask AI</h2>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-500/15 border border-blue-400/30 text-blue-300 text-[10px] font-semibold">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    Online
                  </span>
                </div>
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
                  className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                title="Close"
                className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Conversation Feed */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3.5 bg-slate-950 bg-[radial-gradient(ellipse_at_top,_rgba(59,130,246,0.12),transparent_65%)]">
            {messages.length === 0 ? (
              <div className="py-4">
                <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800 text-xs text-slate-300 leading-relaxed flex items-start gap-3">
                  <div className="w-7 h-7 rounded-xl bg-blue-500/15 border border-blue-400/25 flex items-center justify-center shrink-0 mt-0.5">
                    <Sparkles className="w-3.5 h-3.5 text-blue-400" />
                  </div>
                  <p>
                    Ask about projects, tasks, or requests—or tell me to create a task or send a message (I will ask for approval first).
                  </p>
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={msg.id}
                    className={`flex ${isUser ? 'justify-end' : 'justify-start items-end gap-2'}`}
                  >
                    {!isUser && (
                      <div className="w-6 h-6 rounded-full bg-gradient-to-br from-blue-500 to-fuchsia-500 flex items-center justify-center text-white shrink-0 shadow-sm mb-0.5">
                        <Sparkles className="w-3 h-3" />
                      </div>
                    )}
                    <div
                      className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-line ${
                        isUser
                          ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white rounded-br-xs shadow-md shadow-blue-600/20'
                          : 'bg-slate-900 text-slate-100 border border-slate-800 rounded-bl-xs shadow-sm'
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
              <div className="flex items-end gap-2">
                <div className="w-6 h-6 rounded-full bg-gradient-to-br from-blue-500 to-fuchsia-500 flex items-center justify-center text-white shrink-0 shadow-sm">
                  <Sparkles className="w-3 h-3 animate-spin" />
                </div>
                <div className="px-3.5 py-2.5 rounded-2xl rounded-bl-xs bg-slate-900 border border-slate-800 text-xs text-blue-300 font-medium">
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
            className="p-3 border-t border-slate-800 bg-slate-900/95 flex items-center gap-2 shrink-0"
          >
            <input
              type="text"
              placeholder="Ask anything or give a command..."
              value={input}
              onChange={(e) => setInput(e.target.value)}
              className="flex-1 px-4 py-2.5 text-xs bg-slate-950 text-slate-100 placeholder:text-slate-500 border border-slate-700/80 rounded-2xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 focus:outline-hidden"
            />
            <button
              type="submit"
              disabled={!input.trim() || isLoading}
              className="p-2.5 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white shadow-md shadow-blue-600/25 disabled:opacity-40 cursor-pointer transition-all"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}
    </>
  );
};
