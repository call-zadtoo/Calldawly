import {
  ArrowRight,
  Ban,
  Check,
  ExternalLink,
  Image as ImageIcon,
  Link2,
  MessageSquarePlus,
  Mic,
  Phone,
  Reply,
  Send,
  ShieldAlert,
  Smile,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  detectCountryFromDigits,
  formatInternationalNumber,
  normalizePhoneDigits,
} from '../data/countries.ts';
import type { ChatMessage, ChatReplyRef, ChatThreadSummary, SavedContact } from '../types.ts';
import { compressChatImageFile, formatDurationClock } from '../utils/mediaHelpers.ts';
import { VoiceRecorderControl } from './VoiceRecorderControl.tsx';

const QUICK_EMOJIS = ['😊', '❤️', '👍', '😂', '😮', '🙏', '🔥', '🎉', '👏', '🌟', '🤝', '💯'];
const REACTION_CHOICES = ['❤️', '👍', '😂', '😮', '🙏', '🔥'];

interface ChatMessengerViewProps {
  myNormalized?: string;
  blockedNumbers: string[];
  contacts: SavedContact[];
  messages: ChatMessage[];
  activePeer: string | null;
  unreadByPeer: Record<string, number>;
  typingPeers: Record<string, boolean>;
  onSelectPeer: (peerNormalized: string | null) => void;
  onMarkThreadRead: (peerNormalized: string) => void;
  onSendChatMessage: (params: {
    to: string;
    peerName?: string;
    kind: ChatMessage['kind'];
    text?: string;
    mediaDataUrl?: string;
    audioDurationSec?: number;
    linkUrl?: string;
    replyTo?: ChatReplyRef;
  }) => Promise<ChatMessage>;
  onReactToMessage: (peerNormalized: string, messageId: string, emoji: string) => void;
  onDeleteForMe: (messageId: string) => void;
  onDeleteForEveryone: (peerNormalized: string, messageId: string) => void;
  onTyping: (peerNormalized: string, typing: boolean) => void;
  onToggleBlockNumber: (normalized: string) => Promise<boolean>;
  onCallPeer: (normalized: string) => void;
}

function getPreviewSummary(msg: ChatMessage): string {
  if (msg.deletedForAll) return 'تم حذف هذه الرسالة';
  if (msg.kind === 'voicemail' || msg.kind === 'audio') return '🎤 رسالة صوتية';
  if (msg.kind === 'image') return '🖼️ صورة';
  if (msg.kind === 'link') return `🔗 ${msg.linkUrl || msg.text || 'رابط'}`;
  return msg.text || '';
}

export function ChatMessengerView({
  myNormalized,
  blockedNumbers,
  contacts,
  messages,
  activePeer,
  unreadByPeer,
  typingPeers,
  onSelectPeer,
  onMarkThreadRead,
  onSendChatMessage,
  onReactToMessage,
  onDeleteForMe,
  onDeleteForEveryone,
  onTyping,
  onToggleBlockNumber,
  onCallPeer,
}: ChatMessengerViewProps) {
  const [newChatInput, setNewChatInput] = useState('');
  const [textInput, setTextInput] = useState('');
  const [replyTo, setReplyTo] = useState<ChatReplyRef | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showVoiceRecorder, setShowVoiceRecorder] = useState(false);
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [linkDraft, setLinkDraft] = useState('');
  const [openMenuMsgId, setOpenMenuMsgId] = useState<string | null>(null);
  const [zoomedImageUrl, setZoomedImageUrl] = useState<string | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const touchStartXRef = useRef<number | null>(null);
  const swipeMsgIdRef = useRef<string | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // Build isolated 1-on-1 thread summaries
  const threads = useMemo<ChatThreadSummary[]>(() => {
    const map = new Map<string, ChatThreadSummary>();
    for (const m of messages) {
      if (m.deletedForSelf) continue;
      if (myNormalized && m.peerNormalized === myNormalized) continue;
      const saved = contacts.find((c) => c.normalized === m.peerNormalized);
      const existing = map.get(m.peerNormalized);
      const preview = getPreviewSummary(m);
      if (!existing || m.createdAt >= existing.lastTimestamp) {
        map.set(m.peerNormalized, {
          peerNormalized: m.peerNormalized,
          peerName: saved?.name || m.peerName || formatInternationalNumber(m.peerNormalized),
          peerFormatted: m.peerFormatted || formatInternationalNumber(m.peerNormalized),
          lastMessageText: preview,
          lastTimestamp: m.createdAt,
          unreadCount: unreadByPeer[m.peerNormalized] || 0,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.lastTimestamp - a.lastTimestamp);
  }, [contacts, messages, myNormalized, unreadByPeer]);

  const activeThreadMessages = useMemo(() => {
    if (!activePeer) return [];
    return messages
      .filter((m) => m.peerNormalized === activePeer && !m.deletedForSelf)
      .sort((a, b) => a.createdAt - b.createdAt);
  }, [activePeer, messages]);

  useEffect(() => {
    if (activePeer) {
      onMarkThreadRead(activePeer);
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [activePeer, activeThreadMessages.length, onMarkThreadRead]);

  const activePeerSaved = activePeer
    ? contacts.find((c) => c.normalized === activePeer)
    : undefined;
  const activePeerCountry = activePeer ? detectCountryFromDigits(activePeer) : undefined;
  const activePeerFormatted = activePeer ? formatInternationalNumber(activePeer) : '';
  const activePeerDisplayName =
    activePeerSaved?.name ||
    threads.find((t) => t.peerNormalized === activePeer)?.peerName ||
    activePeerCountry?.nameAr ||
    activePeerFormatted;
  const isPeerBlocked = activePeer ? blockedNumbers.includes(activePeer) : false;

  const handleStartNewChat = (e: React.FormEvent) => {
    e.preventDefault();
    setChatError(null);
    const clean = normalizePhoneDigits(newChatInput);
    if (clean.length < 6) {
      setChatError('أدخل رقماً دولياً صحيحاً (6 أرقام على الأقل).');
      return;
    }
    if (myNormalized && clean === myNormalized) {
      setChatError('لا يمكنك فتح محادثة مع رقمك نفسه.');
      return;
    }
    setNewChatInput('');
    onSelectPeer(clean);
  };

  const handleSendTextOrLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePeer || isPeerBlocked) return;
    setChatError(null);

    const trimmedText = textInput.trim();
    const trimmedLink = linkDraft.trim();
    if (!trimmedText && !trimmedLink) return;

    // Auto-detect URL inside text if user pasted a link directly
    const urlMatch = trimmedText.match(/(https?:\/\/[^\s]+)/i);
    const kind: ChatMessage['kind'] = trimmedLink || urlMatch ? 'link' : 'text';
    const finalLink = trimmedLink || urlMatch?.[1];

    setSending(true);
    try {
      await onSendChatMessage({
        to: activePeer,
        peerName: activePeerDisplayName,
        kind,
        text: trimmedText || finalLink,
        linkUrl: finalLink,
        replyTo: replyTo || undefined,
      });
      setTextInput('');
      setLinkDraft('');
      setShowLinkInput(false);
      setShowEmojiPicker(false);
      setReplyTo(null);
      onTyping(activePeer, false);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'تعذر إرسال الرسالة.');
    } finally {
      setSending(false);
    }
  };

  const handleImagePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activePeer || isPeerBlocked) return;
    setChatError(null);
    setSending(true);
    try {
      const dataUrl = await compressChatImageFile(file);
      await onSendChatMessage({
        to: activePeer,
        peerName: activePeerDisplayName,
        kind: 'image',
        text: textInput.trim() || undefined,
        mediaDataUrl: dataUrl,
        replyTo: replyTo || undefined,
      });
      setTextInput('');
      setReplyTo(null);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'تعذر إرسال الصورة.');
    } finally {
      setSending(false);
    }
  };

  const triggerReplyForMessage = (msg: ChatMessage) => {
    setReplyTo({
      id: msg.id,
      senderName: msg.isOutgoing ? 'أنت' : activePeerDisplayName,
      previewText: getPreviewSummary(msg).slice(0, 90),
    });
    setOpenMenuMsgId(null);
  };

  // ==================== VIEW A: THREAD LIST ====================
  if (!activePeer) {
    return (
      <div className="flex-1 min-h-0 flex flex-col px-3.5 py-3 space-y-3 overflow-y-auto">
        <div className="flex items-center justify-between">
          <div>
            <h4 className="text-xs font-bold text-white">الرسائل الخاصة</h4>
            <p className="text-[10px] text-slate-400">
              محادثات مشفرة ومعزولة لكل رقم على حدة
            </p>
          </div>
          <span className="text-[10px] text-emerald-400 font-semibold">
            {threads.length} محادثة
          </span>
        </div>

        {/* Start chat with any number */}
        <form onSubmit={handleStartNewChat} className="flex items-center gap-1.5">
          <input
            type="tel"
            dir="ltr"
            value={newChatInput}
            onChange={(e) => setNewChatInput(normalizePhoneDigits(e.target.value))}
            placeholder="أدخل رقماً دولياً للمراسلة (+970...)"
            className="flex-1 h-9 px-3 rounded-xl bg-slate-900 border border-slate-800 text-xs font-mono-num text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500 text-left"
          />
          <button
            type="submit"
            className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            <span>بدء</span>
          </button>
        </form>

        {chatError && <p className="text-[11px] text-rose-400">{chatError}</p>}

        {threads.length === 0 ? (
          <div className="my-auto py-8 text-center space-y-2">
            <p className="text-xs text-slate-400 leading-relaxed">
              لا توجد رسائل بعد. أدخل أي رقم دولي بالأعلى أو اختر صديقاً من المفضلة لبدء المحادثة فوراً.
            </p>
            {contacts.length > 0 && (
              <div className="flex flex-wrap justify-center gap-1.5 pt-2">
                {contacts.slice(0, 4).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onSelectPeer(c.normalized)}
                    className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 hover:border-emerald-500/50 text-[11px] text-slate-200"
                  >
                    {c.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            {threads.map((thread) => {
              const c = detectCountryFromDigits(thread.peerNormalized);
              const blocked = blockedNumbers.includes(thread.peerNormalized);
              return (
                <button
                  key={thread.peerNormalized}
                  type="button"
                  onClick={() => onSelectPeer(thread.peerNormalized)}
                  className="w-full p-3 rounded-2xl bg-slate-900 hover:bg-slate-800/90 border border-slate-800 flex items-center justify-between gap-2 text-right transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      {c && <span className="text-sm shrink-0">{c.flag}</span>}
                      <span className="text-xs font-bold text-white truncate">
                        {thread.peerName}
                      </span>
                      {blocked && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300">
                          محظور
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-400 truncate mt-0.5">
                      {thread.lastMessageText}
                    </p>
                  </div>

                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span dir="ltr" className="text-[9px] font-mono-num text-slate-500">
                      {new Date(thread.lastTimestamp).toLocaleTimeString('en-GB', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    {thread.unreadCount > 0 && (
                      <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-500 text-[10px] font-bold text-slate-950 flex items-center justify-center">
                        {thread.unreadCount}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // ==================== VIEW B: ACTIVE 1-ON-1 CHAT THREAD ====================
  return (
    <div className="flex-1 min-h-0 flex flex-col relative">
      {/* Zoomed Image Lightbox */}
      {zoomedImageUrl && (
        <div
          onClick={() => setZoomedImageUrl(null)}
          className="absolute inset-0 z-40 bg-black/90 flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setZoomedImageUrl(null)}
            className="absolute top-3 left-3 w-8 h-8 rounded-full bg-slate-800 text-white flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
          <img
            src={zoomedImageUrl}
            alt="معاينة الصورة"
            className="max-w-full max-h-full rounded-xl object-contain"
          />
        </div>
      )}

      {/* Chat Header */}
      <div className="px-3 py-2 bg-slate-900/95 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => {
              onSelectPeer(null);
              setReplyTo(null);
              setOpenMenuMsgId(null);
            }}
            aria-label="رجوع"
            className="w-7 h-7 rounded-lg hover:bg-slate-800 text-slate-300 flex items-center justify-center shrink-0"
          >
            <ArrowRight className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-1 text-xs font-bold text-white truncate">
              {activePeerCountry && <span>{activePeerCountry.flag}</span>}
              <span className="truncate">{activePeerDisplayName}</span>
            </div>
            <div className="text-[10px] text-slate-400 truncate">
              {typingPeers[activePeer] ? (
                <span className="text-emerald-400 font-semibold">يكتب الآن...</span>
              ) : (
                <span dir="ltr" className="font-mono-num">
                  {activePeerFormatted}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => void onToggleBlockNumber(activePeer)}
            title={isPeerBlocked ? 'إلغاء حظر هذا الرقم' : 'حظر المراسلات والاتصال'}
            className={`h-7 px-2 rounded-lg text-[10px] font-semibold inline-flex items-center gap-1 ${
              isPeerBlocked
                ? 'bg-rose-600 text-white'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
            }`}
          >
            <Ban className="w-3 h-3" />
            <span>{isPeerBlocked ? 'محظور' : 'حظر'}</span>
          </button>

          <button
            type="button"
            onClick={() => onCallPeer(activePeer)}
            disabled={isPeerBlocked}
            title="اتصال صوتي"
            className="w-7 h-7 rounded-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white flex items-center justify-center"
          >
            <Phone className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Messages Timeline — strictly vertical stack with clear spacing (zero overlap) */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 py-3 space-y-3 bg-slate-950">
        {activeThreadMessages.length === 0 ? (
          <div className="text-center py-10 px-4 text-[11px] text-slate-500 leading-relaxed">
            ابدأ مراسلة خاصة مع{' '}
            <span dir="ltr" className="font-mono-num text-slate-300">
              {activePeerFormatted}
            </span>
            . يمكنك إرسال نصوص، صور ثابتة أو متحركة، روابط، رسائل صوتية، والسحب للرد.
          </div>
        ) : (
          activeThreadMessages.map((msg) => {
            const reactionList = Object.entries(msg.reactions || {});
            const isMenuOpen = openMenuMsgId === msg.id;

            return (
              <div
                key={msg.id}
                onTouchStart={(e) => {
                  touchStartXRef.current = e.touches[0]?.clientX ?? null;
                  swipeMsgIdRef.current = msg.id;
                }}
                onTouchEnd={(e) => {
                  if (touchStartXRef.current === null || swipeMsgIdRef.current !== msg.id) return;
                  const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
                  if (Math.abs(endX - touchStartXRef.current) > 48 && !msg.deletedForAll) {
                    triggerReplyForMessage(msg);
                  }
                  touchStartXRef.current = null;
                  swipeMsgIdRef.current = null;
                }}
                className={`flex flex-col ${
                  msg.isOutgoing ? 'items-start' : 'items-end'
                }`}
              >
                <div
                  onClick={() =>
                    setOpenMenuMsgId((cur) => (cur === msg.id ? null : msg.id))
                  }
                  className={`relative max-w-[84%] rounded-2xl px-3 py-2 text-xs leading-relaxed break-words cursor-pointer transition-colors ${
                    msg.deletedForAll
                      ? 'bg-slate-900/60 border border-slate-800 text-slate-500 italic'
                      : msg.isOutgoing
                        ? 'bg-emerald-900/90 border border-emerald-700/60 text-white rounded-tr-sm'
                        : 'bg-slate-800 border border-slate-700 text-slate-100 rounded-tl-sm'
                  }`}
                >
                  {/* Quoted Reply Block */}
                  {!msg.deletedForAll && msg.replyTo && (
                    <div className="mb-1.5 px-2 py-1 rounded-lg bg-black/25 border-r-2 border-emerald-400 text-[10px] text-slate-300">
                      <div className="font-bold text-emerald-300 truncate">
                        {msg.replyTo.senderName}
                      </div>
                      <div className="truncate opacity-85">{msg.replyTo.previewText}</div>
                    </div>
                  )}

                  {msg.deletedForAll ? (
                    <span>تم حذف هذه الرسالة لدى الجميع</span>
                  ) : (
                    <div className="space-y-1.5">
                      {msg.kind === 'image' && msg.mediaDataUrl && (
                        <img
                          src={msg.mediaDataUrl}
                          alt="صورة مرسلة"
                          onClick={(e) => {
                            e.stopPropagation();
                            setZoomedImageUrl(msg.mediaDataUrl || null);
                          }}
                          className="rounded-xl max-h-44 w-auto object-contain bg-black/20"
                        />
                      )}

                      {(msg.kind === 'audio' || msg.kind === 'voicemail') && msg.mediaDataUrl && (
                        <div className="space-y-1" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-between gap-2 text-[10px] text-emerald-300 font-semibold">
                            <span>
                              {msg.kind === 'voicemail' ? 'بريد صوتي' : 'رسالة صوتية'}
                            </span>
                            {typeof msg.audioDurationSec === 'number' && (
                              <span dir="ltr" className="font-mono-num">
                                {formatDurationClock(msg.audioDurationSec)}
                              </span>
                            )}
                          </div>
                          <audio
                            controls
                            src={msg.mediaDataUrl}
                            className="w-48 h-8"
                          />
                        </div>
                      )}

                      {msg.linkUrl && (
                        <a
                          href={msg.linkUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          dir="ltr"
                          className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-black/25 hover:bg-black/40 text-sky-300 underline text-[11px] break-all"
                        >
                          <ExternalLink className="w-3 h-3 shrink-0" />
                          <span>{msg.linkUrl}</span>
                        </a>
                      )}

                      {msg.text && msg.text !== msg.linkUrl && (
                        <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                      )}
                    </div>
                  )}

                  <div className="mt-1 flex items-center justify-end gap-1 text-[9px] text-slate-300/70 font-mono-num">
                    <span dir="ltr">
                      {new Date(msg.createdAt).toLocaleTimeString('en-GB', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    {msg.isOutgoing && <Check className="w-2.5 h-2.5 text-emerald-300" />}
                  </div>
                </div>

                {/* Reactions Row */}
                {reactionList.length > 0 && !msg.deletedForAll && (
                  <div className="mt-1 flex flex-wrap gap-1 px-1">
                    {reactionList.map(([reactor, emoji]) => (
                      <span
                        key={`${msg.id}-${reactor}`}
                        className="px-1.5 py-0.5 rounded-md bg-slate-900 border border-slate-700 text-[11px]"
                      >
                        {emoji}
                      </span>
                    ))}
                  </div>
                )}

                {/* Context Action Bar (React / Swipe-Reply / Delete for me / Delete for all) */}
                {isMenuOpen && !msg.deletedForAll && (
                  <div className="mt-1.5 p-1.5 rounded-xl bg-slate-900 border border-slate-700 shadow-lg space-y-1.5 z-20">
                    <div className="flex items-center gap-1">
                      {REACTION_CHOICES.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => {
                            onReactToMessage(activePeer, msg.id, emoji);
                            setOpenMenuMsgId(null);
                          }}
                          className="w-7 h-7 rounded-lg hover:bg-slate-800 text-sm flex items-center justify-center"
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center gap-1 border-t border-slate-800 pt-1">
                      <button
                        type="button"
                        onClick={() => triggerReplyForMessage(msg)}
                        className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] text-emerald-300 inline-flex items-center gap-1"
                      >
                        <Reply className="w-3 h-3" />
                        <span>إشارة / رد</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteForMe(msg.id);
                          setOpenMenuMsgId(null);
                        }}
                        className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-300 inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>حذف لدي</span>
                      </button>
                      {msg.isOutgoing && (
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteForEveryone(activePeer, msg.id);
                            setOpenMenuMsgId(null);
                          }}
                          className="px-2 py-1 rounded-lg bg-rose-600/20 hover:bg-rose-600/35 text-[10px] text-rose-300 inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>حذف لدى الجميع</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Blocked Banner */}
      {isPeerBlocked && (
        <div className="px-3 py-2 bg-rose-950/70 border-t border-rose-800/70 flex items-center justify-between gap-2 text-[11px] text-rose-200">
          <span className="inline-flex items-center gap-1">
            <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
            <span>تم حظر هذا الطرف.</span>
          </span>
          <button
            type="button"
            onClick={() => void onToggleBlockNumber(activePeer)}
            className="px-2 py-0.5 rounded bg-rose-600 text-white font-semibold text-[10px]"
          >
            إلغاء الحظر
          </button>
        </div>
      )}

      {chatError && (
        <div className="px-3 py-1 bg-rose-950 text-rose-300 text-[10px] border-t border-rose-900">
          {chatError}
        </div>
      )}

      {/* Composer Area */}
      {!isPeerBlocked && (
        <div className="p-2 bg-slate-900 border-t border-slate-800 space-y-2 shrink-0">
          {replyTo && (
            <div className="px-2.5 py-1.5 rounded-lg bg-slate-950 border-r-2 border-emerald-500 flex items-center justify-between gap-2 text-[10px]">
              <div className="min-w-0">
                <div className="font-bold text-emerald-400">{replyTo.senderName}</div>
                <div className="text-slate-400 truncate">{replyTo.previewText}</div>
              </div>
              <button
                type="button"
                onClick={() => setReplyTo(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {showEmojiPicker && (
            <div className="p-1.5 rounded-xl bg-slate-950 border border-slate-800 flex flex-wrap gap-1 justify-center">
              {QUICK_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => setTextInput((t) => t + em)}
                  className="w-7 h-7 rounded-lg hover:bg-slate-800 text-base flex items-center justify-center"
                >
                  {em}
                </button>
              ))}
            </div>
          )}

          {showLinkInput && (
            <div className="flex items-center gap-1.5">
              <input
                type="url"
                dir="ltr"
                value={linkDraft}
                onChange={(e) => setLinkDraft(e.target.value)}
                placeholder="https://example.com"
                className="flex-1 h-8 px-2.5 rounded-lg bg-slate-950 border border-slate-700 text-[11px] text-white focus:outline-none focus:border-emerald-500 text-left"
              />
              <button
                type="button"
                onClick={() => {
                  setShowLinkInput(false);
                  setLinkDraft('');
                }}
                className="p-1 text-slate-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {showVoiceRecorder ? (
            <div className="space-y-1.5">
              <VoiceRecorderControl
                compact
                dark
                sendLabel="إرسال الفويس"
                onSend={async (audioDataUrl, durationSec) => {
                  await onSendChatMessage({
                    to: activePeer,
                    peerName: activePeerDisplayName,
                    kind: 'audio',
                    mediaDataUrl: audioDataUrl,
                    audioDurationSec: durationSec,
                    replyTo: replyTo || undefined,
                  });
                  setReplyTo(null);
                  setShowVoiceRecorder(false);
                }}
                onClear={() => setShowVoiceRecorder(false)}
              />
            </div>
          ) : (
            <form onSubmit={handleSendTextOrLink} className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setShowEmojiPicker((v) => !v)}
                aria-label="ايموجي"
                className="w-8 h-8 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-amber-300 flex items-center justify-center shrink-0"
              >
                <Smile className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                aria-label="إرسال صورة أو GIF"
                className="w-8 h-8 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-emerald-300 flex items-center justify-center shrink-0"
              >
                <ImageIcon className="w-4 h-4" />
              </button>
              <input
                ref={imageInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={(e) => void handleImagePicked(e)}
                className="hidden"
              />

              <button
                type="button"
                onClick={() => setShowLinkInput((v) => !v)}
                aria-label="إرسال رابط"
                className="w-8 h-8 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-sky-300 flex items-center justify-center shrink-0"
              >
                <Link2 className="w-4 h-4" />
              </button>

              <input
                type="text"
                value={textInput}
                onChange={(e) => {
                  setTextInput(e.target.value);
                  onTyping(activePeer, e.target.value.trim().length > 0);
                }}
                placeholder="اكتب رسالة..."
                className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
              />

              {textInput.trim() || linkDraft.trim() ? (
                <button
                  type="submit"
                  disabled={sending}
                  aria-label="إرسال"
                  className="w-9 h-9 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white flex items-center justify-center shrink-0"
                >
                  <Send className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowVoiceRecorder(true)}
                  aria-label="تسجيل فويس"
                  className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-emerald-400 flex items-center justify-center shrink-0"
                >
                  <Mic className="w-4 h-4" />
                </button>
              )}
            </form>
          )}
        </div>
      )}
    </div>
  );
}
