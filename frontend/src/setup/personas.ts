export type Persona = 'professor' | 'investor' | 'beginner' | 'interviewer'

/** Display text for the persona cards, from PRD FR-03. The agent instructions live in backend/src/personas.ts. */
export const PERSONA_CARDS: { id: Persona; name: string; focus: string; asks: string }[] = [
  {
    id: 'professor',
    name: 'Professor',
    focus: 'Technical correctness and conceptual understanding.',
    asks: 'Asks about methodology, reasoning, implementation and limitations, and challenges unclear or unsupported claims.',
  },
  {
    id: 'investor',
    name: 'Investor',
    focus: 'Value proposition, market opportunity, feasibility, business model and scalability.',
    asks: 'Asks about risks, costs, competition and potential returns.',
  },
  {
    id: 'beginner',
    name: 'Beginner',
    focus: 'Whether your explanations are understandable.',
    asks: 'Asks about unfamiliar terms and basic concepts, and points out where you assume too much prior knowledge.',
  },
  {
    id: 'interviewer',
    name: 'Interviewer',
    focus: 'Your understanding and how well you explain your decisions.',
    asks: 'Asks about technical choices, problem solving, trade-offs and practical applications.',
  },
]
