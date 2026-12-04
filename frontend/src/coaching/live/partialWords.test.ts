// Tests for turning live partial transcripts into new words, and for the echo window. Pure code, no audio.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { PartialWordTracker, isEchoWindow } from './partialWords.ts'

describe('PartialWordTracker', () => {
  it('returns only the words a partial adds', () => {
    const t = new PartialWordTracker()
    assert.deepEqual(t.partial('hello'), ['hello'])
    assert.deepEqual(t.partial('hello every'), ['every'])
    assert.deepEqual(t.partial('hello everyone today'), ['today'])
  })

  it('returns nothing for the same or a shorter partial (a revision)', () => {
    const t = new PartialWordTracker()
    t.partial('one two three')
    assert.deepEqual(t.partial('one two three'), [])
    assert.deepEqual(t.partial('one to'), [])
    assert.deepEqual(t.partial('one two three four'), ['four'])
  })

  it('a commit returns words no partial showed, then starts a new segment', () => {
    const t = new PartialWordTracker()
    t.partial('the sensor reads')
    assert.deepEqual(t.committed('the sensor reads every ten seconds'), ['every', 'ten', 'seconds'])
    assert.deepEqual(t.partial('next'), ['next'])
  })

  it('a commit that adds nothing returns nothing', () => {
    const t = new PartialWordTracker()
    t.partial('all of it here')
    assert.deepEqual(t.committed('all of it here'), [])
  })

  it('ignores empty and whitespace-only text', () => {
    const t = new PartialWordTracker()
    assert.deepEqual(t.partial(''), [])
    assert.deepEqual(t.partial('   '), [])
    assert.deepEqual(t.committed('  '), [])
  })

  it('reset forgets the segment', () => {
    const t = new PartialWordTracker()
    t.partial('a b c')
    t.reset()
    assert.deepEqual(t.partial('a b'), ['a', 'b'])
  })
})

describe('isEchoWindow', () => {
  it('is true while the coach speaks', () => {
    assert.equal(isEchoWindow(5_000, true, null, 800), true)
  })
  it('stays true for the tail after the audio ends, then turns false', () => {
    assert.equal(isEchoWindow(10_799, false, 10_000, 800), true)
    assert.equal(isEchoWindow(10_800, false, 10_000, 800), false)
  })
  it('is false before the coach has ever spoken', () => {
    assert.equal(isEchoWindow(1_000, false, null, 800), false)
  })
})
