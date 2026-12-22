import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  Send,
  Paperclip,
  User,
  X,
  FileText,
  Download
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { messageService } from '../../services/messageService';
import {
  joinConversation,
  leaveConversation,
  subscribeToNewMessages,
  unsubscribeFromNewMessages,
  joinUserRoom,
  leaveUserRoom,
  subscribeToConversationActivity,
  unsubscribeFromConversationActivity
} from '../../services/socketService';

const ACCENT_STYLES = {
  violet: {
    ring: 'focus:ring-violet-500',
    activeItem: 'bg-violet-50/80 border-l-4 border-violet-600',
    bubble: 'bg-violet-600 text-white rounded-tr-xs shadow-xs',
    fileBox: 'bg-violet-700 border-violet-500',
    attachHover: 'hover:text-violet-600 hover:bg-violet-50',
    sendBtn: 'bg-violet-600 hover:bg-violet-500'
  },
  indigo: {
    ring: 'focus:ring-indigo-500',
    activeItem: 'bg-indigo-50/70 border-l-4 border-indigo-600',
    bubble: 'bg-indigo-600 text-white rounded-tr-xs shadow-xs',
    fileBox: 'bg-indigo-700 border-indigo-500',
    attachHover: 'hover:text-indigo-600 hover:bg-indigo-50',
    sendBtn: 'bg-indigo-600 hover:bg-indigo-500'
  },
  teal: {
    ring: 'focus:ring-teal-500',
    activeItem: 'bg-teal-50/70 border-l-4 border-teal-600',
    bubble: 'bg-teal-600 text-white rounded-tr-xs shadow-xs',
    fileBox: 'bg-teal-700 border-teal-500',
    attachHover: 'hover:text-teal-600 hover:bg-teal-50',
    sendBtn: 'bg-teal-600 hover:bg-teal-500'
  }
};

/**
 * Sort contacts so users with the most recent sent/received message appear at the top.
 */
const sortContactsByActivity = (list, activityMap) =>
  [...list].sort((a, b) => {
    const timeA = activityMap[a.id] || 0;
    const timeB = activityMap[b.id] || 0;
    if (timeA !== timeB) return timeB - timeA;
    return (a.name || '').localeCompare(b.name || '');
  });

/**
 * Shared real-time direct messaging view supporting search across clients, developers, and admins.
 */
export const DirectMessages = ({ accent = 'indigo', selfRole = 'CLIENT' } = {}) => {
  const { currentUser, users } = useApp();
  const [contacts, setContacts] = useState([]);
  const [selectedContactId, setSelectedContactId] = useState(null);
  const [activeConv, setActiveConv] = useState(null);
  const [messages, setMessages] = useState([]);
  const [messageText, setMessageText] = useState('');
  const [attachmentFile, setAttachmentFile] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const fileInputRef = useRef(null);
  const messagesEndRef = useRef(null);
  const activityMapRef = useRef({});

  const theme = ACCENT_STYLES[accent] || ACCENT_STYLES.indigo;

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const bumpContactToTop = (contactId, timestamp) => {
    if (!contactId) return;
    const ts = timestamp ? new Date(timestamp).getTime() : Date.now();
    activityMapRef.current = {
      ...activityMapRef.current,
      [contactId]: Math.max(activityMapRef.current[contactId] || 0, ts)
    };
    setContacts((prev) => sortContactsByActivity(prev, activityMapRef.current));
  };

  // Fetch all users and conversations, ordering most recently messaged contacts at the top
  useEffect(() => {
    const loadContacts = async () => {
      try {
        setIsLoading(true);
        const [usersRes, convsRes] = await Promise.all([
          messageService.getUsersByRole('ALL').catch(() => null),
          messageService.getConversations().catch(() => null)
        ]);
        let list = usersRes?.success && Array.isArray(usersRes.users) ? usersRes.users : [];

        if (list.length === 0) {
          const [clientRes, devRes, adminRes] = await Promise.all([
            messageService.getUsersByRole('CLIENT').catch(() => null),
            messageService.getUsersByRole('DEVELOPER').catch(() => null),
            messageService.getUsersByRole('ADMIN').catch(() => null)
          ]);
          list = [
            ...(clientRes?.success && Array.isArray(clientRes.users) ? clientRes.users : []),
            ...(devRes?.success && Array.isArray(devRes.users) ? devRes.users : []),
            ...(adminRes?.success && Array.isArray(adminRes.users) ? adminRes.users : [])
          ];
        }

        const nextActivityMap = { ...activityMapRef.current };
        if (convsRes?.success && Array.isArray(convsRes.conversations)) {
          convsRes.conversations.forEach((conv) => {
            const hasMessages =
              (Array.isArray(conv.messages) && conv.messages.length > 0) ||
              (conv.lastMessage && conv.lastMessage !== 'Conversation initialized');
            if (!hasMessages) return;

            const otherId = conv.clientId === currentUser?.id ? conv.adminId : conv.clientId;
            if (!otherId) return;
            const ts = new Date(conv.lastMessageTime || conv.updatedAt).getTime();
            if (ts > (nextActivityMap[otherId] || 0)) {
              nextActivityMap[otherId] = ts;
            }
          });
        }
        activityMapRef.current = nextActivityMap;

        const source = list.length > 0 ? list : users || [];
        const uniqueContacts = source
          .filter((u) => u && u.id !== currentUser?.id)
          .filter((u, idx, arr) => arr.findIndex((item) => item.id === u.id) === idx);
        const sorted = sortContactsByActivity(uniqueContacts, nextActivityMap);

        setContacts(sorted);
        setSelectedContactId((prev) => (prev && sorted.some((u) => u.id === prev) ? prev : sorted[0]?.id || null));
      } catch (err) {
        console.warn('Failed to fetch users for messaging, using context users:', err.message);
        const fallback = sortContactsByActivity(
          (users || []).filter((u) => u && u.id !== currentUser?.id),
          activityMapRef.current
        );
        setContacts(fallback);
        if (fallback.length > 0) setSelectedContactId(fallback[0].id);
      } finally {
        setIsLoading(false);
      }
    };

    loadContacts();
  }, [users, currentUser?.id]);

  // Load or create conversation with selected contact
  useEffect(() => {
    if (!selectedContactId) return;
    let joinedConvId = null;

    const loadConv = async () => {
      try {
        const res = await messageService.getOrCreateConversation(selectedContactId);
        if (res && res.success && res.conversation) {
          joinedConvId = res.conversation.id;
          setActiveConv(res.conversation);
          setMessages(res.conversation.messages || []);
          joinConversation(res.conversation.id);
        }
      } catch (err) {
        console.error('Failed to load conversation:', err);
      }
    };

    loadConv();

    return () => {
      if (joinedConvId) {
        leaveConversation(joinedConvId);
      }
    };
  }, [selectedContactId]);

  // Join current user's notification room to bump incoming senders to the top in real time
  useEffect(() => {
    if (!currentUser?.id) return;
    joinUserRoom(currentUser.id);

    subscribeToConversationActivity((payload) => {
      if (!payload) return;
      const otherId = payload.clientId === currentUser.id ? payload.adminId : payload.clientId;
      bumpContactToTop(otherId, payload.lastMessageTime);
    });

    return () => {
      unsubscribeFromConversationActivity();
      leaveUserRoom(currentUser.id);
    };
  }, [currentUser?.id]);

  // Listen to real-time Socket.IO new messages
  useEffect(() => {
    subscribeToNewMessages((newMsg) => {
      if (activeConv && newMsg.conversationId === activeConv.id) {
        setMessages((prev) => {
          if (prev.some((m) => m.id === newMsg.id)) return prev;
          return [...prev, newMsg];
        });
        const otherId = activeConv.clientId === currentUser?.id ? activeConv.adminId : activeConv.clientId;
        bumpContactToTop(otherId, newMsg.timestamp);
      }
    });

    return () => {
      unsubscribeFromNewMessages();
    };
  }, [activeConv, currentUser?.id]);

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const handleSend = async (e) => {
    e.preventDefault();
    if ((!messageText.trim() && !attachmentFile) || !activeConv) return;

    const textToSend = messageText.trim();
    const fileToSend = attachmentFile;

    setMessageText('');
    setAttachmentFile(null);

    try {
      const res = fileToSend
        ? await messageService.sendMessageWithAttachment(activeConv.id, textToSend, fileToSend)
        : await messageService.sendMessage(activeConv.id, textToSend);

      if (res && res.success && res.message) {
        setMessages((prev) => {
          if (prev.some((m) => m.id === res.message.id)) return prev;
          return [...prev, res.message];
        });
        bumpContactToTop(selectedContactId, res.message.timestamp);
      }
    } catch (err) {
      console.error('Error sending message:', err);
    }
  };

  const selectedContact = contacts.find((c) => c.id === selectedContactId);
  const query = searchQuery.trim().toLowerCase();
  const filteredContacts = contacts.filter(
    (c) =>
      !query ||
      (c.name || '').toLowerCase().includes(query) ||
      (c.email || '').toLowerCase().includes(query) ||
      (c.role || '').toLowerCase().includes(query)
  );

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Messages</h1>
      </div>

      <div className="bg-white rounded-3xl border border-slate-200 shadow-2xs overflow-hidden h-[620px] flex flex-col md:flex-row">
        {/* Left: Contact list */}
        <div className="w-full md:w-80 border-r border-slate-200 flex flex-col shrink-0 bg-slate-50/50">
          <div className="p-4 border-b border-slate-200 bg-white">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search by name..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className={`w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 ${theme.ring} focus:outline-hidden`}
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {isLoading ? (
              <div className="p-6 text-center text-xs text-slate-400">Loading users...</div>
            ) : filteredContacts.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">No users found</div>
            ) : (
              filteredContacts.map((contact) => {
                const isSelected = selectedContactId === contact.id;
                return (
                  <button
                    key={contact.id}
                    type="button"
                    onClick={() => setSelectedContactId(contact.id)}
                    className={`w-full text-left p-4 flex items-center gap-3 cursor-pointer transition-colors ${
                      isSelected ? theme.activeItem : 'hover:bg-slate-100/60'
                    }`}
                  >
                    {contact.avatar ? (
                      <img
                        src={contact.avatar}
                        alt={contact.name}
                        className="w-9 h-9 rounded-full object-cover shrink-0 ring-2 ring-slate-200"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded-full bg-gradient-to-tr from-indigo-500 to-violet-600 flex items-center justify-center text-white font-bold text-xs shrink-0">
                        <User className="w-4 h-4" />
                      </div>
                    )}

                    <div className="flex-1 min-w-0">
                      <h3 className="text-xs font-bold text-slate-900 truncate">
                        {contact.name}
                      </h3>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Active Chat */}
        {activeConv ? (
          <div className="flex-1 flex flex-col bg-white">
            <div className="px-6 py-3.5 border-b border-slate-200 flex items-center justify-between bg-white shrink-0">
              <div className="flex items-center gap-3">
                {selectedContact?.avatar ? (
                  <img
                    src={selectedContact.avatar}
                    alt={selectedContact.name}
                    className="w-9 h-9 rounded-full object-cover shrink-0 ring-2 ring-slate-200"
                  />
                ) : (
                  <div className="w-9 h-9 rounded-full bg-gradient-to-tr from-indigo-500 to-violet-600 flex items-center justify-center text-white font-bold text-xs shadow-2xs shrink-0">
                    <User className="w-4 h-4" />
                  </div>
                )}
                <h3 className="text-sm font-bold text-slate-900">
                  {selectedContact?.name || activeConv.clientName}
                </h3>
              </div>
            </div>

            <div className="flex-1 p-6 overflow-y-auto space-y-4 bg-slate-50/40">
              {messages.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-400">
                  No messages yet. Send a message to start real-time chat.
                </div>
              ) : (
                messages.map((msg) => {
                  const isMe = currentUser ? msg.senderId === currentUser.id : msg.senderRole === selfRole;
                  const formattedTime = new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                    >
                      <span className="text-[10px] text-slate-400 mb-1 px-1">
                        {msg.senderName} • {formattedTime}
                      </span>
                      <div
                        className={`max-w-lg p-3.5 rounded-2xl text-xs leading-relaxed ${
                          isMe
                            ? theme.bubble
                            : 'bg-white text-slate-800 border border-slate-200 rounded-tl-xs shadow-2xs'
                        }`}
                      >
                        {msg.attachmentUrl && (
                          <div className="mb-2">
                            {msg.attachmentType?.startsWith('image/') ? (
                              <a href={msg.attachmentUrl} target="_blank" rel="noopener noreferrer">
                                <img src={msg.attachmentUrl} alt="Attachment" className="max-w-full rounded-lg max-h-48 object-cover" />
                              </a>
                            ) : (
                              <div className={`flex items-center gap-2 p-2 rounded-lg border ${isMe ? theme.fileBox : 'bg-slate-100 border-slate-200'}`}>
                                <FileText className="w-5 h-5 shrink-0" />
                                <div className="flex-1 min-w-0 overflow-hidden">
                                  <p className="truncate font-medium">{msg.attachmentName}</p>
                                  <p className="text-[10px] opacity-80">{msg.attachmentSize}</p>
                                </div>
                                <a href={msg.attachmentUrl} target="_blank" rel="noopener noreferrer" className="shrink-0 p-1.5 rounded-full hover:bg-black/10">
                                  <Download className="w-4 h-4" />
                                </a>
                              </div>
                            )}
                          </div>
                        )}
                        {msg.text && <div>{msg.text}</div>}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            <div className="bg-white border-t border-slate-200 flex flex-col">
              {attachmentFile && (
                <div className="px-4 py-2 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2 text-slate-700">
                    <Paperclip className="w-3.5 h-3.5" />
                    <span className="truncate max-w-xs">{attachmentFile.name}</span>
                  </div>
                  <button type="button" onClick={() => setAttachmentFile(null)} className="text-slate-400 hover:text-red-500">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
              <form onSubmit={handleSend} className="p-4 flex items-center gap-3">
                <input
                  type="file"
                  className="hidden"
                  ref={fileInputRef}
                  onChange={(e) => setAttachmentFile(e.target.files[0])}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className={`p-2.5 text-slate-400 ${theme.attachHover} rounded-xl transition-colors cursor-pointer`}
                >
                  <Paperclip className="w-5 h-5" />
                </button>
                <input
                  type="text"
                  placeholder="Type a message..."
                  value={messageText}
                  onChange={(e) => setMessageText(e.target.value)}
                  className={`flex-1 px-4 py-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 ${theme.ring} focus:outline-hidden`}
                />
                <button
                  type="submit"
                  className={`px-5 py-2.5 rounded-xl ${theme.sendBtn} text-white text-xs font-semibold shadow-md flex items-center gap-1.5 cursor-pointer`}
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send</span>
                </button>
              </form>
            </div>
          </div>
        ) : (
          <div className="flex-1 flex items-center justify-center p-8 text-center text-slate-400">
            Select a person to begin messaging
          </div>
        )}
      </div>
    </div>
  );
};
