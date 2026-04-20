import type { ChatSession } from '../types';

interface Props {
  sessions: ChatSession[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
}

function fmtTime(t: number) {
  const d = new Date(t);
  const today = new Date();
  const isToday = d.toDateString() === today.toDateString();
  if (isToday) {
    return d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString('ko-KR', { month: 'short', day: 'numeric' });
}

export function Sidebar({ sessions, activeId, onSelect, onNew, onDelete }: Props) {
  return (
    <nav>
      <h2>세션</h2>
      <button onClick={onNew}>+ 새 대화</button>
      {sessions.length === 0 ? (
        <p><em>저장된 세션이 없습니다.</em></p>
      ) : (
        <ol>
          {sessions.map((s) => (
            <li key={s.id}>
              <button onClick={() => onSelect(s.id)}>
                {s.id === activeId ? '▸ ' : '  '}
                <strong>{s.title}</strong>
              </button>
              <small>
                {' '}
                ({s.messages.length} msg · {fmtTime(s.updatedAt)})
              </small>
              <button
                onClick={() => {
                  if (confirm(`"${s.title}" 삭제할까요?`)) onDelete(s.id);
                }}
              >
                삭제
              </button>
            </li>
          ))}
        </ol>
      )}
    </nav>
  );
}
