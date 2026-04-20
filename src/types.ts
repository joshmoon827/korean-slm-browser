export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface GenerateParams {
  temperature?: number;
  top_p?: number;
  top_k?: number;
  max_new_tokens?: number;
}

export type WorkerIncomingMessage =
  | { type: 'load' }
  | { type: 'generate'; messages: ChatMessage[]; params?: GenerateParams }
  | { type: 'abort' };

export type WorkerOutgoingMessage =
  | { type: 'loading'; status: string; progress?: number; file?: string }
  | { type: 'ready' }
  | { type: 'token'; token: string }
  | { type: 'done'; fullText: string; tokens: number; elapsedMs: number; aborted: boolean }
  | { type: 'error'; message: string };

export interface ChatSession {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
}
