import { stripDeliveryTags } from '../feasibility/deliveryTags'
import { FIXTURE_QA_TURNS } from '../fixtures'
import type { Persona } from '../setup/personas'

/**
 * Example questions for the landing page preview.
 * The Professor's come from the synthetic Q&A in /fixtures (its first two real questions, delivery tags stripped).
 * No fixture exists for the other three personas, so theirs are short illustrative examples written for this preview.
 */
const professorFromFixture = FIXTURE_QA_TURNS.filter((t) => t.role === 'agent' && !t.interrupted && t.message.includes('?'))
  .map((t) => stripDeliveryTags(t.message))
  .filter((text) => text.length > 40)
  .slice(0, 2)

export const SAMPLE_QUESTIONS: Record<Persona, string[]> = {
  professor: professorFromFixture,
  investor: ['Who pays for this first, and how much will they pay?', 'What stops a bigger company from copying this in six months?'],
  beginner: ['You said "latency" a few times. What does that mean in plain words?', 'Can you give me a simple example of how someone would use this?'],
  interviewer: ['Why did you pick that approach over the alternatives you considered?', 'If you rebuilt this today, what is the first thing you would change?'],
}
