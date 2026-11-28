import { ConversationProvider } from '@elevenlabs/react'
import { Lab } from './Lab'
import { useLabStore } from './useLabStore'

/** Milestone 2 throwaway feasibility page. Not the real UI. */
export default function FeasibilityPage({ fixtureMode }: { fixtureMode: boolean }) {
  const store = useLabStore()

  return (
    <ConversationProvider
      onConnect={({ conversationId }) => {
        store.mark('connected')
        store.setConversationId(conversationId)
        store.addLog(`SDK connected. conversationId=${conversationId}`)
      }}
      onDisconnect={(details) => {
        store.mark('qaEnded')
        store.addLog(
          details.reason === 'error'
            ? `SDK disconnected (error): ${details.message}`
            : `SDK disconnected (${details.reason})`,
        )
        if (details.reason === 'error') {
          store.addError({
            source: 'sdk disconnect',
            code: details.closeCode !== undefined ? String(details.closeCode) : details.context.type,
            status: null,
            message: details.closeReason || details.message,
            item: 4,
          })
        } else if (details.reason === 'agent' && details.closeCode !== undefined && details.closeCode !== 1000) {
          store.addError({
            source: 'sdk disconnect',
            code: String(details.closeCode),
            status: null,
            message: details.closeReason || 'The connection was closed with an abnormal close code.',
          })
        }
      }}
      onError={(message) => {
        store.addLog(`SDK error: ${message}`)
        store.addError({ source: 'sdk', code: null, status: null, message, item: /microphone|getUserMedia|permission|audio input/i.test(message) ? 3 : 4 })
      }}
      onMessage={({ message, role }) => {
        store.addQaTurn({ role, message })
        if (role === 'agent') store.mark('firstAgentMessage')
      }}
      onModeChange={({ mode }) => {
        if (mode === 'speaking') store.mark('firstSpeaking')
        store.addLog(`mode → ${mode}`)
      }}
      onStatusChange={({ status }) => store.addLog(`status → ${status}`)}
    >
      <Lab store={store} fixtureMode={fixtureMode} />
    </ConversationProvider>
  )
}
