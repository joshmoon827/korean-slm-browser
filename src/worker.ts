import {
  AutoProcessor,
  Gemma4ForConditionalGeneration,
  TextStreamer,
  env,
} from '@huggingface/transformers';
import type {
  WorkerIncomingMessage,
  WorkerOutgoingMessage,
  ChatMessage,
  GenerateParams,
} from './types';

env.allowLocalModels = false;
env.useBrowserCache = true;

const MODEL_ID = 'onnx-community/gemma-4-E2B-it-ONNX';

let processor: any = null;
let model: any = null;
let abortRequested = false;

function send(msg: WorkerOutgoingMessage) {
  self.postMessage(msg);
}

const onProgress = (info: any) => {
  const status = info?.status;
  const file = info?.file ?? info?.name ?? '';

  if (status === 'progress_total') {
    send({
      type: 'loading',
      status: '모델 로딩 중...',
      progress: typeof info.progress === 'number' ? Math.round(info.progress) : 0,
    });
    return;
  }

  const progress =
    typeof info?.progress === 'number'
      ? Math.round(info.progress)
      : typeof info?.loaded === 'number' && typeof info?.total === 'number' && info.total > 0
        ? Math.round((info.loaded / info.total) * 100)
        : 0;

  if (status === 'downloading') {
    send({ type: 'loading', status: `다운로드: ${file}`, progress, file });
  } else if (status === 'loading') {
    send({ type: 'loading', status: `로딩: ${file}`, progress, file });
  } else if (status === 'initiate') {
    send({ type: 'loading', status: `초기화: ${file}`, progress: 0, file });
  } else if (status === 'done') {
    send({ type: 'loading', status: `완료: ${file}`, progress: 100, file });
  }
};

async function load() {
  send({ type: 'loading', status: '[boot] Gemma-4 E2B 모델 로드 시작...', progress: 0 });
  try {
    processor = await AutoProcessor.from_pretrained(MODEL_ID, {
      progress_callback: onProgress,
    });
    model = await Gemma4ForConditionalGeneration.from_pretrained(MODEL_ID, {
      dtype: 'q4f16',
      device: 'webgpu',
      progress_callback: onProgress,
    });
    send({ type: 'ready' });
  } catch (err) {
    console.warn('[Worker] WebGPU 실패, WASM 폴백:', err);
    try {
      send({ type: 'loading', status: '[fallback] CPU(WASM) 모드로 전환', progress: 0 });
      processor = await AutoProcessor.from_pretrained(MODEL_ID, {
        progress_callback: onProgress,
      });
      model = await Gemma4ForConditionalGeneration.from_pretrained(MODEL_ID, {
        dtype: 'q4',
        device: 'wasm',
        progress_callback: onProgress,
      });
      send({ type: 'ready' });
    } catch (err2) {
      send({
        type: 'error',
        message: `모델 로드 실패: ${err2 instanceof Error ? err2.message : String(err2)}`,
      });
    }
  }
}

function buildMessages(messages: ChatMessage[]) {
  const systemContent = messages.find((m) => m.role === 'system')?.content?.trim() ?? '';
  const conversation = messages.filter((m) => m.role !== 'system');

  const result: { role: string; content: { type: string; text: string }[] }[] = [];
  let firstUserPatched = false;

  for (const m of conversation) {
    let text = m.content;
    if (m.role === 'user' && !firstUserPatched && systemContent) {
      text = `${systemContent}\n\n${text}`;
      firstUserPatched = true;
    }
    result.push({
      role: m.role,
      content: [{ type: 'text', text }],
    });
  }
  return result;
}

class AbortSignal {}

async function generate(messages: ChatMessage[], params?: GenerateParams) {
  if (!processor || !model) {
    send({ type: 'error', message: '모델이 아직 로드되지 않았습니다.' });
    return;
  }

  abortRequested = false;
  const startTime = performance.now();
  let tokenCount = 0;
  let fullText = '';
  let aborted = false;

  try {
    const formatted = buildMessages(messages);

    const prompt = processor.apply_chat_template(formatted, {
      enable_thinking: false,
      add_generation_prompt: true,
    });

    const inputs = await processor(prompt, null, null, {
      add_special_tokens: false,
    });

    const streamer = new TextStreamer(processor.tokenizer, {
      skip_prompt: true,
      skip_special_tokens: true,
      callback_function: (text: string) => {
        if (abortRequested) {
          throw new AbortSignal();
        }
        if (text) {
          tokenCount += 1;
          fullText += text;
          send({ type: 'token', token: text });
        }
      },
    });

    await model.generate({
      ...inputs,
      max_new_tokens: params?.max_new_tokens ?? 1024,
      do_sample: true,
      temperature: params?.temperature ?? 1.0,
      top_p: params?.top_p ?? 0.95,
      top_k: params?.top_k ?? 64,
      streamer,
    });
  } catch (err) {
    if (err instanceof AbortSignal || (err instanceof Error && err.message === 'ABORT')) {
      aborted = true;
    } else {
      console.error('[Worker] 생성 에러:', err);
      send({
        type: 'error',
        message: `생성 오류: ${err instanceof Error ? err.message : String(err)}`,
      });
      return;
    }
  }

  const elapsedMs = performance.now() - startTime;
  send({ type: 'done', fullText, tokens: tokenCount, elapsedMs, aborted });
}

self.addEventListener('message', (event: MessageEvent<WorkerIncomingMessage>) => {
  const msg = event.data;
  if (msg.type === 'load') load();
  else if (msg.type === 'generate') generate(msg.messages, msg.params);
  else if (msg.type === 'abort') abortRequested = true;
});
