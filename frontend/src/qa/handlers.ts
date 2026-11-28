import type { DisconnectionDetails, MessagePayload } from '@elevenlabs/react'

/** The ElevenLabs callbacks that the Q&A screen listens to. The provider forwards its callbacks here. */
export interface SdkHandlers {
  onConnect: (props: { conversationId: string }) => void
  onDisconnect: (details: DisconnectionDetails) => void
  onError: (message: string) => void
  onMessage: (props: Pick<MessagePayload, 'message' | 'role'>) => void
}

export const NO_HANDLERS: SdkHandlers = {
  onConnect: () => {},
  onDisconnect: () => {},
  onError: () => {},
  onMessage: () => {},
}
