import { ConversationProvider } from '@elevenlabs/react'
import { useRef } from 'react'
import type { PresentationResult } from '../presentation/transcript'
import type { SetupData } from '../setup/SetupPage'
import { NO_HANDLERS, type SdkHandlers } from './handlers'
import { QaScreen } from './QaScreen'
import type { QaResult } from './transcript'

/**
 * Page 3: the voice Q&A. The ElevenLabs callbacks go on the provider, as on the Milestone 2 test page,
 * and are forwarded to the screen, which holds all of the session logic.
 */
export function QaPage({
  setup,
  presentation,
  fixtureMode,
  existing,
  onResult,
  onGenerateReport,
  onBack,
}: {
  setup: SetupData
  presentation: PresentationResult
  fixtureMode: boolean
  onResult: (result: QaResult | null) => void
  onGenerateReport: () => void
  onBack: () => void
  /** A finished Q&A from an earlier visit to this screen. Read once when the screen opens. */
  existing: QaResult | null
}) {
  const handlersRef = useRef<SdkHandlers>(NO_HANDLERS)
  return (
    <ConversationProvider
      onConnect={(props) => handlersRef.current.onConnect(props)}
      onDisconnect={(details) => handlersRef.current.onDisconnect(details)}
      onError={(message) => handlersRef.current.onError(message)}
      onMessage={(props) => handlersRef.current.onMessage(props)}
    >
      <QaScreen
        setup={setup}
        presentation={presentation}
        fixtureMode={fixtureMode}
        handlersRef={handlersRef}
        onResult={onResult}
        onGenerateReport={onGenerateReport}
        onBack={onBack}
        existing={existing}
      />
    </ConversationProvider>
  )
}
