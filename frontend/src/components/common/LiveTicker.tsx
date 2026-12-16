import React, { useEffect, useState } from 'react';
import { wsService } from '../../services/websocket';
import { WebSocketEvent } from '../../types';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { formatTime24IST } from '../../utils/formatters';

interface TickerMessage {
  id: string;
  type: 'state' | 'recovery';
  text: string;
  time: string;
}

export const LiveTicker: React.FC = () => {
  const [messages, setMessages] = useState<TickerMessage[]>([]);

  useEffect(() => {
    const unsubState = wsService.subscribe('job_state', (evt: WebSocketEvent) => {
      const data = evt.data;
      const newMsg: TickerMessage = {
        id: Math.random().toString(),
        type: 'state',
        text: `Job #${data.job_id} transitioned: ${data.from_state} ➔ ${data.to_state} (${data.reason || 'Normal'})`,
        time: formatTime24IST(new Date()),
      };
      setMessages((prev) => [newMsg, ...prev].slice(0, 5));
      setTimeout(() => {
        setMessages((prev) => prev.filter((m) => m.id !== newMsg.id));
      }, 4000);
    });

    const unsubRecov = wsService.subscribe('recovery_event', (evt: WebSocketEvent) => {
      const data = evt.data;
      const newMsg: TickerMessage = {
        id: Math.random().toString(),
        type: 'recovery',
        text: `RECOVERY: Job #${data.job_id} worker loss detected. Action: ${data.action} (retry ${data.retry_count}/2)`,
        time: formatTime24IST(new Date()),
      };
      setMessages((prev) => [newMsg, ...prev].slice(0, 5));
      setTimeout(() => {
        setMessages((prev) => prev.filter((m) => m.id !== newMsg.id));
      }, 6000);
    });

    return () => {
      unsubState();
      unsubRecov();
    };
  }, []);

  if (messages.length === 0) return null;

  const latest = messages[0];

  return (
    <div className="fixed bottom-5 right-5 z-40 max-w-md w-full animate-in slide-in-from-bottom duration-300">
      <div className={`glass-card p-3.5 border shadow-2xl flex items-center justify-between gap-3 ${
        latest.type === 'recovery'
          ? 'bg-rose-950/80 border-rose-500/40 text-rose-200'
          : 'bg-slate-900/85 border-sky-500/30 text-sky-200'
      }`}>
        <div className="flex items-center gap-2.5 overflow-hidden">
          <div className={`p-1.5 rounded-lg flex-shrink-0 ${
            latest.type === 'recovery' ? 'bg-rose-500/20 text-rose-400' : 'bg-sky-500/20 text-sky-400'
          }`}>
            {latest.type === 'recovery' ? <AlertTriangle className="w-4 h-4" /> : <RefreshCw className="w-4 h-4 animate-spin" />}
          </div>
          <div className="truncate">
            <span className="text-xs font-semibold block truncate">{latest.text}</span>
            <span className="text-[10px] text-slate-400 font-mono">{latest.time}</span>
          </div>
        </div>
        <button
          onClick={() => setMessages([])}
          className="text-xs text-slate-400 hover:text-white px-2 py-1 rounded hover:bg-white/10 flex-shrink-0"
        >
          Dismiss
        </button>
      </div>
    </div>
  );
};
