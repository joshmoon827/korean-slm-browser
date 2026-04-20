import { useState, useEffect, useRef, useCallback } from 'react';
import type { WorkerOutgoingMessage, ChatMessage } from './types';
import { useChatSessions } from './hooks/useChatSessions';
import { Sidebar } from './components/Sidebar';
import { Markdown } from './components/Markdown';
import 'highlight.js/styles/atom-one-dark.css';
import './App.css';

const SYSTEM_PROMPT =
  '한국어로 답변해 주세요.';

const PARAMS = {
  temperature: 1.0,
  top_p: 0.95,
  top_k: 64,
  max_new_tokens: 1024,
};

type ModelStatus = 'idle' | 'loading' | 'ready' | 'generating' | 'error';

interface LoadingInfo {
  status: string;
  progress: number;
  file?: string;
}

interface DisplayMessage {
  role: 'user' | 'assistant';
  content: string;
}

export default function App() {
  const [modelStatus, setModelStatus] = useState<ModelStatus>('idle');
  const [loadingInfo, setLoadingInfo] = useState<LoadingInfo>({ status: '', progress: 0 });
  const [input, setInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [streamingMsg, setStreamingMsg] = useState<DisplayMessage | null>(null);
  const [lastMeta, setLastMeta] = useState<string | null>(null);

  const sessions = useChatSessions();
  const workerRef = useRef<Worker | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // sessions API의 최신 참조를 ref로 보관 (worker handler stale closure 방지)
  const sessionsRef = useRef(sessions);
  useEffect(() => {
    sessionsRef.current = sessions;
  });

  // Worker 초기화
  useEffect(() => {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    workerRef.current = worker;

    worker.addEventListener('message', (event: MessageEvent<WorkerOutgoingMessage>) => {
      const msg = event.data;
      switch (msg.type) {
        case 'loading':
          setModelStatus('loading');
          setLoadingInfo({
            status: msg.status,
            progress: msg.progress ?? 0,
            file: msg.file,
          });
          break;
        case 'ready':
          setModelStatus('ready');
          setLoadingInfo({ status: '준비 완료', progress: 100 });
          break;
        case 'token':
          setStreamingMsg((prev) =>
            prev ? { ...prev, content: prev.content + msg.token } : prev
          );
          break;
        case 'done': {
          const tps =
            msg.elapsedMs > 0 ? (msg.tokens / (msg.elapsedMs / 1000)).toFixed(1) : '0.0';
          const meta = `${msg.tokens} tokens · ${(msg.elapsedMs / 1000).toFixed(1)}s · ${tps} tok/s${
            msg.aborted ? ' · 중단됨' : ''
          }`;
          const liveSessions = sessionsRef.current;
          // #region agent log
          fetch('http://127.0.0.1:7772/ingest/eefb9754-e4da-4c78-8959-529185e2411d',{method:'POST',headers:{'Content-Type':'application/json','X-Debug-Session-Id':'40f855'},body:JSON.stringify({sessionId:'40f855',runId:'post-fix',hypothesisId:'H-A,H-C',location:'App.tsx:done-enter',message:'done event 수신 (ref)',data:{fullTextLen:msg.fullText.length,tokens:msg.tokens,activeId:liveSessions.activeId,sessionsLen:liveSessions.sessions.length,activeMsgLen:liveSessions.active?.messages.length},timestamp:Date.now()})}).catch(()=>{});
          // #endregion
          // assistant 메시지를 sessions에 추가 (ref로 최신 API 사용)
          if (msg.fullText) {
            liveSessions.updateActiveMessages((msgs) => [
              ...msgs,
              { role: 'assistant', content: msg.fullText },
            ]);
          }
          setStreamingMsg(null);
          setLastMeta(meta);
          setModelStatus('ready');
          break;
        }
        case 'error':
          setErrorMsg(msg.message);
          setModelStatus('error');
          setStreamingMsg(null);
          break;
      }
    });

    worker.addEventListener('error', (e: ErrorEvent) => {
      setErrorMsg(`Worker 에러: ${e.message || '알 수 없는 오류'}`);
      setModelStatus('error');
    });

    return () => {
      worker.terminate();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 액션
  const handleLoad = () => {
    setErrorMsg(null);
    setModelStatus('loading');
    setLoadingInfo({ status: '모델 로드 시작...', progress: 0 });
    workerRef.current?.postMessage({ type: 'load' });
  };

  const handleSend = useCallback(() => {
    const text = input.trim();
    if (!text || modelStatus !== 'ready') return;

    let session = sessions.active;
    if (!session) session = sessions.createSession();

    const userMsg: ChatMessage = { role: 'user', content: text };
    sessions.updateActiveMessages((prev) => [...prev, userMsg]);
    setInput('');

    setStreamingMsg({ role: 'assistant', content: '' });
    setLastMeta(null);

    const messagesToSend: ChatMessage[] = [
      { role: 'system', content: SYSTEM_PROMPT },
      ...(session.messages ?? []),
      userMsg,
    ];

    setModelStatus('generating');
    workerRef.current?.postMessage({
      type: 'generate',
      messages: messagesToSend,
      params: PARAMS,
    });
  }, [input, modelStatus, sessions]);

  const handleAbort = () => {
    if (modelStatus === 'generating') {
      workerRef.current?.postMessage({ type: 'abort' });
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const copyMessage = (content: string) => {
    navigator.clipboard.writeText(content).catch(() => {});
  };

  const messages = sessions.active?.messages ?? [];
  const isReady = modelStatus === 'ready';
  const isGen = modelStatus === 'generating';
  const isLoading = modelStatus === 'loading';

  return (
    <div>
      <header>
        <h1>K-SLM · 한국어 AI 비서</h1>
        <p>
          모델: <code>onnx-community/gemma-4-E2B-it-ONNX</code> ·
          상태: <strong>{modelStatus}</strong>
          {sessions.active && (
            <> · 세션: <em>{sessions.active.title}</em> ({messages.length} msg)</>
          )}
        </p>
      </header>

      <hr />

      {/* 로딩 상태 */}
      {isLoading && (
        <section>
          <p>
            <strong>{loadingInfo.status}</strong>
            {loadingInfo.file && <> — {loadingInfo.file}</>}
          </p>
          <progress value={loadingInfo.progress} max={100}>
            {loadingInfo.progress}%
          </progress>
          <span> {loadingInfo.progress}%</span>
        </section>
      )}

      {/* 에러 */}
      {errorMsg && modelStatus === 'error' && (
        <section>
          <p>⚠️ <strong>{errorMsg}</strong></p>
          <button onClick={handleLoad}>다시 시도</button>
        </section>
      )}

      {/* 모델 미로드 시 안내 */}
      {modelStatus === 'idle' && (
        <section>
          <p>
            브라우저에서 직접 동작하는 한국어 AI입니다. 첫 실행 시 약 1.5GB 모델을
            다운로드합니다 (이후 캐시).
          </p>
          <button onClick={handleLoad}>모델 로드 시작</button>
        </section>
      )}

      <hr />

      <div>
        {/* 사이드바 */}
        <aside>
          <Sidebar
            sessions={sessions.sessions}
            activeId={sessions.activeId}
            onSelect={sessions.setActiveId}
            onNew={() => sessions.createSession()}
            onDelete={sessions.deleteSession}
          />
        </aside>

        <hr />

        {/* 메인 채팅 */}
        <main>
          <h2>대화</h2>

          {messages.length === 0 && !streamingMsg && (
            <p><em>아직 대화가 없습니다. 메시지를 입력해보세요.</em></p>
          )}

          <ul>
            {messages.map((m, i) => (
              <li key={i}>
                <p>
                  <strong>{m.role === 'user' ? '나' : 'Gemma'}:</strong>
                </p>
                {m.role === 'user' ? (
                  <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit' }}>
                    {m.content}
                  </pre>
                ) : (
                  <Markdown content={m.content} />
                )}
                <button onClick={() => copyMessage(m.content)}>복사</button>
              </li>
            ))}

            {streamingMsg && (
              <li>
                <p><strong>Gemma:</strong> <em>(생성 중...)</em></p>
                {streamingMsg.content ? (
                  <Markdown content={streamingMsg.content} />
                ) : (
                  <p><em>...</em></p>
                )}
              </li>
            )}
          </ul>

          {lastMeta && !streamingMsg && (
            <p><small>{lastMeta}</small></p>
          )}

          <hr />

          {/* 입력 */}
          <section>
            <label htmlFor="composer-input"><strong>메시지 입력</strong></label>
            <br />
            <textarea
              id="composer-input"
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                isGen
                  ? '생성 중... (응답 중단 가능)'
                  : isReady
                    ? '메시지를 입력하세요 (Enter 전송, Shift+Enter 줄바꿈)'
                    : '먼저 모델을 로드하세요'
              }
              rows={4}
              cols={80}
              disabled={!isReady && !isGen}
            />
            <br />
            {isGen ? (
              <button onClick={handleAbort}>■ 중단</button>
            ) : (
              <button onClick={handleSend} disabled={!input.trim() || !isReady}>
                ▶ 전송
              </button>
            )}
          </section>
        </main>
      </div>

      <hr />
      <footer>
        <small>
          모든 추론은 브라우저 내부에서 수행됩니다. 데이터는 외부로 전송되지 않습니다.
          모델/앱 자원은 Service Worker로 캐싱되어 오프라인에서도 동작합니다.
        </small>
      </footer>
    </div>
  );
}
