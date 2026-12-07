import { Client, IMessage, StompSubscription } from '@stomp/stompjs';
import { getAccessToken } from './api';

export function resolveWsUrl(): string {
  const configured = import.meta.env.VITE_WS_URL;
  if (configured) return configured;
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export interface StompHandle {
  disconnect: () => void;
}

export function connectStompTopic(
  topics: string[],
  onMessage: (topic: string, payload: unknown) => void,
  onStatusChange?: (connected: boolean) => void
): StompHandle {
  const token = getAccessToken();
  if (!token || topics.length === 0) {
    return { disconnect: () => {} };
  }

  const subs: StompSubscription[] = [];
  const client = new Client({
    brokerURL: resolveWsUrl(),
    connectHeaders: {
      Authorization: `Bearer ${token}`,
    },
    reconnectDelay: 3500,
    heartbeatIncoming: 10000,
    heartbeatOutgoing: 10000,
    onConnect: () => {
      onStatusChange?.(true);
      topics.forEach((topic) => {
        const sub = client.subscribe(topic, (msg: IMessage) => {
          try {
            onMessage(topic, JSON.parse(msg.body));
          } catch {
            onMessage(topic, msg.body);
          }
        });
        subs.push(sub);
      });
    },
    onWebSocketClose: () => {
      onStatusChange?.(false);
    },
    onStompError: () => {
      onStatusChange?.(false);
    },
  });

  client.activate();

  return {
    disconnect: () => {
      subs.forEach((s) => {
        try {
          s.unsubscribe();
        } catch {
          // ignore
        }
      });
      client.deactivate();
      onStatusChange?.(false);
    },
  };
}
