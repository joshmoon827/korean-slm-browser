// 5173 포트를 점유한 프로세스를 모두 종료한 뒤 vite를 띄울 수 있게 한다.
import { execSync } from 'node:child_process';

const PORT = 5173;

try {
  const out = execSync(`lsof -ti:${PORT}`, { stdio: ['ignore', 'pipe', 'ignore'] })
    .toString()
    .trim();
  if (out) {
    out.split('\n').forEach((pid) => {
      const n = Number(pid);
      if (!Number.isFinite(n)) return;
      try {
        process.kill(n, 'SIGKILL');
        console.log(`[predev] killed pid=${n} on :${PORT}`);
      } catch {
        /* already gone */
      }
    });
  }
} catch {
  // 포트에 아무것도 없음 → 정상
}
