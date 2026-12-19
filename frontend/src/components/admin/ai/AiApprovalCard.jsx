import React, { useState } from 'react';
import { CheckCircle2, XCircle, ShieldAlert, ListPlus, Send } from 'lucide-react';

const PRIORITY_OPTIONS = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];

/**
 * Human-in-the-Loop (HITL) approval card rendered inside the dark Ask AI drawer
 * when the LangGraph agent pauses before creating a task or sending a message.
 */
export const AiApprovalCard = ({
  approval,
  status,
  projects = [],
  users = [],
  onApprove,
  onCancel,
  isSubmitting
}) => {
  const [draft, setDraft] = useState(() => ({ ...(approval?.payload || {}) }));

  if (!approval) return null;

  const isCreateTask = approval.actionType === 'CREATE_TASK';
  const developers = users.filter((u) => u.role === 'DEVELOPER');
  const recipients = users.filter((u) => u.role !== 'ADMIN');
  const isResolved = status === 'approved' || status === 'cancelled';

  const handleProjectChange = (projectId) => {
    const chosen = projects.find((p) => p.id === projectId);
    setDraft((prev) => ({
      ...prev,
      projectId,
      projectName: chosen?.name || ''
    }));
  };

  const handleDeveloperChange = (developerId) => {
    const chosen = developers.find((d) => d.id === developerId);
    setDraft((prev) => ({
      ...prev,
      assignedDeveloperId: developerId,
      assignedDeveloperName: chosen?.name || ''
    }));
  };

  const handleRecipientChange = (recipientId) => {
    const chosen = recipients.find((r) => r.id === recipientId);
    setDraft((prev) => ({
      ...prev,
      recipientId,
      recipientName: chosen?.name || ''
    }));
  };

  const inputCls =
    'w-full px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-950 text-xs text-slate-100 focus:ring-1 focus:ring-blue-500 focus:border-blue-500 focus:outline-hidden disabled:opacity-60';

  return (
    <div className="mt-2.5 rounded-2xl border border-blue-500/30 bg-slate-950/90 p-3.5 space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-bold text-white">
          {isCreateTask ? (
            <ListPlus className="w-4 h-4 text-blue-400 shrink-0" />
          ) : (
            <Send className="w-4 h-4 text-blue-400 shrink-0" />
          )}
          <span>{isCreateTask ? 'Confirm New Task' : 'Confirm Message'}</span>
        </div>

        {status === 'approved' ? (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-[10px] font-semibold">
            <CheckCircle2 className="w-3 h-3" />
            Approved
          </span>
        ) : status === 'cancelled' ? (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-300 text-[10px] font-semibold">
            <XCircle className="w-3 h-3" />
            Cancelled
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/30 text-amber-300 text-[10px] font-semibold">
            <ShieldAlert className="w-3 h-3" />
            Waiting Approval
          </span>
        )}
      </div>

      {isCreateTask ? (
        <div className="space-y-2">
          <div>
            <label className="block text-[10px] font-semibold text-slate-400 mb-0.5">Task Title</label>
            <input
              type="text"
              disabled={isResolved || isSubmitting}
              value={draft.title || ''}
              onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
              className={inputCls}
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] font-semibold text-slate-400 mb-0.5">Project</label>
              <select
                disabled={isResolved || isSubmitting}
                value={draft.projectId || ''}
                onChange={(e) => handleProjectChange(e.target.value)}
                className={inputCls}
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-semibold text-slate-400 mb-0.5">Developer</label>
              <select
                disabled={isResolved || isSubmitting}
                value={draft.assignedDeveloperId || ''}
                onChange={(e) => handleDeveloperChange(e.target.value)}
                className={inputCls}
              >
                {developers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] font-semibold text-slate-400 mb-0.5">Priority</label>
              <select
                disabled={isResolved || isSubmitting}
                value={draft.priority || 'MEDIUM'}
                onChange={(e) => setDraft((prev) => ({ ...prev, priority: e.target.value }))}
                className={inputCls}
              >
                {PRIORITY_OPTIONS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-semibold text-slate-400 mb-0.5">Due Date</label>
              <input
                type="date"
                disabled={isResolved || isSubmitting}
                value={draft.dueDate || ''}
                onChange={(e) => setDraft((prev) => ({ ...prev, dueDate: e.target.value }))}
                className={inputCls}
              />
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div>
            <label className="block text-[10px] font-semibold text-slate-400 mb-0.5">Recipient</label>
            <select
              disabled={isResolved || isSubmitting}
              value={draft.recipientId || ''}
              onChange={(e) => handleRecipientChange(e.target.value)}
              className={inputCls}
            >
              {recipients.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-semibold text-slate-400 mb-0.5">Message</label>
            <textarea
              rows={2}
              disabled={isResolved || isSubmitting}
              value={draft.text || ''}
              onChange={(e) => setDraft((prev) => ({ ...prev, text: e.target.value }))}
              className={inputCls}
            />
          </div>
        </div>
      )}

      {!isResolved && (
        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onCancel}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-semibold text-[11px] cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => onApprove(draft)}
            className="px-4 py-1.5 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-bold text-[11px] shadow-xs cursor-pointer disabled:opacity-50"
          >
            {isSubmitting ? 'Applying...' : 'Approve'}
          </button>
        </div>
      )}
    </div>
  );
};
