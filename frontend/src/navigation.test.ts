// Tests for the navigation rules. No browser and no network.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { isViewReachable, resolveView, viewFromHash, VIEW_HASH, VIEW_ORDER, type Progress } from './navigation.ts'

const none: Progress = { hasSlides: false, hasSetup: false, hasTranscript: false, hasReport: false }
const draftOnly: Progress = { ...none, hasSlides: true }
const started: Progress = { ...draftOnly, hasSetup: true }
const talked: Progress = { ...started, hasTranscript: true }
const reported: Progress = { ...talked, hasReport: true }

describe('viewFromHash', () => {
  it('reads every route', () => {
    for (const view of VIEW_ORDER) assert.equal(viewFromHash(VIEW_HASH[view]), view)
  })
  it('tolerates a missing slash, a trailing slash and capitals', () => {
    assert.equal(viewFromHash('#setup'), 'setup')
    assert.equal(viewFromHash('#/qa/'), 'qa')
    assert.equal(viewFromHash('#/Report'), 'report')
  })
  it('falls back to landing for an empty or unknown hash', () => {
    assert.equal(viewFromHash(''), 'landing')
    assert.equal(viewFromHash('#'), 'landing')
    assert.equal(viewFromHash('#/nope'), 'landing')
  })
})

describe('resolveView', () => {
  it('always allows landing and setup', () => {
    assert.equal(resolveView('landing', none), 'landing')
    assert.equal(resolveView('setup', none), 'setup')
  })
  it('sends a stage request to landing with no slides, and to setup with slides that are not started', () => {
    assert.equal(resolveView('presentation', none), 'landing')
    assert.equal(resolveView('presentation', draftOnly), 'setup')
    assert.equal(resolveView('presentation', started), 'presentation')
  })
  it('needs a transcript for Q&A and falls back to the stage', () => {
    assert.equal(resolveView('qa', started), 'presentation')
    assert.equal(resolveView('qa', none), 'landing')
    assert.equal(resolveView('qa', talked), 'qa')
  })
  it('needs a report for the report screen and falls back to Q&A', () => {
    assert.equal(resolveView('report', talked), 'qa')
    assert.equal(resolveView('report', started), 'presentation')
    assert.equal(resolveView('report', reported), 'report')
  })
  it('does not trust a transcript without a started session', () => {
    assert.equal(resolveView('qa', { ...none, hasTranscript: true }), 'landing')
  })
})

describe('isViewReachable', () => {
  it('keeps Home and Setup open', () => {
    assert.equal(isViewReachable('landing', none, 0), true)
    assert.equal(isViewReachable('setup', none, 0), true)
  })
  it('locks later steps until their prerequisites hold', () => {
    assert.equal(isViewReachable('presentation', draftOnly, 1), false)
    assert.equal(isViewReachable('presentation', started, 2), true)
  })
  it('locks a step that has its data but was not reached yet', () => {
    assert.equal(isViewReachable('qa', talked, 2), false)
    assert.equal(isViewReachable('qa', talked, 3), true)
  })
  it('keeps earlier steps open after going back', () => {
    assert.equal(isViewReachable('report', reported, 4), true)
    assert.equal(isViewReachable('qa', reported, 4), true)
    assert.equal(isViewReachable('presentation', reported, 4), true)
  })
})
