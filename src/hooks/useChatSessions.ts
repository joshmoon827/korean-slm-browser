import { useCallback, useEffect, useRef, useState } from 'react';
import { get as idbGet, set as idbSet, createStore } from 'idb-keyval';
import type { ChatMessage, ChatSession } from '../types';

/* ─────────── IndexedDB store ───────────
 * DB:    k-slm
 * Store: chat
 * Key:   "sessions" (전체 세션 배열을 단일 키로 저장 — 단순함, MVP용)
 *        대화량이 매우 커지면 세션별 키로 쪼개는 형태로 확장 가능
 */
const store = createStore('k-slm', 'chat');
const SESSIONS_KEY = 'sessions';

const LEGACY_LS_KEY = 'korean-slm-sessions-v1';

async function loadFromIDB(): Promise<ChatSession[]> {
  try {
    const data = (await idbGet(SESSIONS_KEY, store)) as ChatSession[] | undefined;
    if (Array.isArray(data)) return data;
  } catch (e) {
    console.warn('[sessions] IDB 로드 실패:', e);
  }

  // 마이그레이션: 기존 localStorage 데이터를 IDB로 옮김
  try {
    const raw = localStorage.getItem(LEGACY_LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ChatSession[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        await idbSet(SESSIONS_KEY, parsed, store);
        localStorage.removeItem(LEGACY_LS_KEY);
        console.log('[sessions] localStorage → IndexedDB 마이그레이션 완료');
        return parsed;
      }
    }
  } catch (e) {
    console.warn('[sessions] 마이그레이션 실패:', e);
  }

  return [];
}

async function saveToIDB(sessions: ChatSession[]): Promise<void> {
  try {
    await idbSet(SESSIONS_KEY, sessions, store);
  } catch (e) {
    console.warn('[sessions] IDB 저장 실패:', e);
  }
}

function newId() {
  return `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function deriveTitle(messages: ChatMessage[]): string {
  const firstUser = messages.find((m) => m.role === 'user')?.content ?? '';
  const trimmed = firstUser.replace(/\s+/g, ' ').trim();
  if (!trimmed) return '새 세션';
  return trimmed.length > 32 ? `${trimmed.slice(0, 32)}…` : trimmed;
}

const BROADCAST_NAME = 'k-slm-sessions-channel';

export function useChatSessions() {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const saveTimerRef = useRef<number | null>(null);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const senderIdRef = useRef<string>(
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  );

  // BroadcastChannel: 같은 origin의 다른 탭과 실시간 동기화
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;

    const channel = new BroadcastChannel(BROADCAST_NAME);
    channelRef.current = channel;

    channel.onmessage = async (e: MessageEvent) => {
      const data = e.data as { type?: string; from?: string } | null;
      // #region agent log
      fetch('http://127.0.0.1:7772/ingest/eefb9754-e4da-4c78-8959-529185e2411d',{method:'POST',headers:{'Content-Type':'application/json','X-Debug-Session-Id':'40f855'},body:JSON.stringify({sessionId:'40f855',hypothesisId:'H-B',location:'useChatSessions:broadcast-onmessage',message:'BroadcastChannel 수신',data:{type:data?.type,from:data?.from,self:senderIdRef.current,isSelf:data?.from===senderIdRef.current},timestamp:Date.now()})}).catch(()=>{});
      // #endregion
      if (!data || data.from === senderIdRef.current) return;

      if (data.type === 'sessions-updated') {
        const fresh = await loadFromIDB();
        // #region agent log
        fetch('http://127.0.0.1:7772/ingest/eefb9754-e4da-4c78-8959-529185e2411d',{method:'POST',headers:{'Content-Type':'application/json','X-Debug-Session-Id':'40f855'},body:JSON.stringify({sessionId:'40f855',hypothesisId:'H-B',location:'useChatSessions:broadcast-overwrite',message:'broadcast로 sessions 덮어쓰기',data:{freshLen:fresh.length,freshMsgLens:fresh.map(s=>s.messages.length)},timestamp:Date.now()})}).catch(()=>{});
        // #endregion
        setSessions(fresh);
      }
    };

    return () => {
      channel.close();
      channelRef.current = null;
    };
  }, []);

  // 초기 로드 (비동기)
  useEffect(() => {
    loadFromIDB().then((data) => {
      setSessions(data);
      setActiveId(data[0]?.id ?? null);
      setHydrated(true);
    });
  }, []);

  // 변경 시 debounce 저장 (200ms) + 다른 탭에 broadcast
  useEffect(() => {
    if (!hydrated) return; // 초기 hydration 끝나기 전엔 저장 안 함
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(async () => {
      await saveToIDB(sessions);
      channelRef.current?.postMessage({
        type: 'sessions-updated',
        from: senderIdRef.current,
      });
    }, 200);
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, [sessions, hydrated]);

  // 탭이 다시 활성화되면 (다른 탭 → 이 탭) IDB에서 fresh data 가져오기
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && hydrated) {
        loadFromIDB().then((fresh) => {
          // 데이터가 실제로 다를 때만 업데이트 (불필요 리렌더 방지)
          setSessions((prev) => {
            try {
              if (JSON.stringify(prev) !== JSON.stringify(fresh)) {
                // #region agent log
                fetch('http://127.0.0.1:7772/ingest/eefb9754-e4da-4c78-8959-529185e2411d',{method:'POST',headers:{'Content-Type':'application/json','X-Debug-Session-Id':'40f855'},body:JSON.stringify({sessionId:'40f855',hypothesisId:'H-B',location:'useChatSessions:visibility-overwrite',message:'visibilitychange로 sessions 덮어쓰기',data:{prevLen:prev.length,freshLen:fresh.length,prevMsgLens:prev.map(s=>s.messages.length),freshMsgLens:fresh.map(s=>s.messages.length)},timestamp:Date.now()})}).catch(()=>{});
                // #endregion
                return fresh;
              }
            } catch {
              return fresh;
            }
            return prev;
          });
        });
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [hydrated]);

  const active = sessions.find((s) => s.id === activeId) ?? null;

  const createSession = useCallback(() => {
    const session: ChatSession = {
      id: newId(),
      title: '새 세션',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: [],
    };
    setSessions((prev) => [session, ...prev]);
    setActiveId(session.id);
    return session;
  }, []);

  const deleteSession = useCallback(
    (id: string) => {
      setSessions((prev) => {
        const filtered = prev.filter((s) => s.id !== id);
        if (id === activeId) {
          setActiveId(filtered[0]?.id ?? null);
        }
        return filtered;
      });
    },
    [activeId]
  );

  const updateActiveMessages = useCallback(
    (updater: (prev: ChatMessage[]) => ChatMessage[]) => {
      // #region agent log
      fetch('http://127.0.0.1:7772/ingest/eefb9754-e4da-4c78-8959-529185e2411d',{method:'POST',headers:{'Content-Type':'application/json','X-Debug-Session-Id':'40f855'},body:JSON.stringify({sessionId:'40f855',hypothesisId:'H-A,H-C',location:'useChatSessions:updateActiveMessages-enter',message:'updateActiveMessages 호출',data:{activeId},timestamp:Date.now()})}).catch(()=>{});
      // #endregion
      setSessions((prev) => {
        const next = prev.map((s) => {
          if (s.id !== activeId) return s;
          const newMessages = updater(s.messages);
          return {
            ...s,
            messages: newMessages,
            updatedAt: Date.now(),
            title: s.title === '새 세션' ? deriveTitle(newMessages) : s.title,
          };
        });
        // #region agent log
        const matched = next.find((s) => s.id === activeId);
        const prevMatched = prev.find((s) => s.id === activeId);
        fetch('http://127.0.0.1:7772/ingest/eefb9754-e4da-4c78-8959-529185e2411d',{method:'POST',headers:{'Content-Type':'application/json','X-Debug-Session-Id':'40f855'},body:JSON.stringify({sessionId:'40f855',hypothesisId:'H-A,H-C',location:'useChatSessions:updateActiveMessages-result',message:'updateActiveMessages 결과',data:{activeId,foundSession:!!matched,prevMsgLen:prevMatched?.messages.length,newMsgLen:matched?.messages.length},timestamp:Date.now()})}).catch(()=>{});
        // #endregion
        return next;
      });
    },
    [activeId]
  );

  const renameSession = useCallback((id: string, title: string) => {
    setSessions((prev) => prev.map((s) => (s.id === id ? { ...s, title } : s)));
  }, []);

  const clearAll = useCallback(() => {
    setSessions([]);
    setActiveId(null);
  }, []);

  return {
    sessions,
    activeId,
    active,
    hydrated,
    setActiveId,
    createSession,
    deleteSession,
    updateActiveMessages,
    renameSession,
    clearAll,
  };
}
