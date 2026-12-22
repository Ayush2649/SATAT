/**
 * Orbit's page tells the app header whether a conversation is going, so the header's
 * "New Chat" button only appears when there is something to start over from.
 */
export const ORBIT_CHAT_STATE_EVENT = "satat:orbit-chat-state";
export interface OrbitChatState { active: boolean }
