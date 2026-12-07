import './style.css'
import {
  addHistoryEntry,
  clearHistory,
  deleteHistoryEntry,
  formatHistoryTime,
  loadHistory,
  updateHistoryEntryResults,
  type HistoryEntry,
} from './history'
import { parseTracklist } from './parse'
import {
  formatDirectLinks,
  hasAnyLink,
  resolveAll,
  type TrackLinks,
} from './search'

const app = document.querySelector<HTMLDivElement>('#app')
if (!app) throw new Error('Missing #app')

app.innerHTML = `
  <div class="bg-glow" aria-hidden="true"></div>
  <main class="shell">
    <header class="hero">
      <p class="brand">Tracklister</p>
      <h1>Paste a tracklist. Get the links.</h1>
      <p class="lede">
        Paste a tracklist and get direct YouTube video links — ready to paste into download tools.
      </p>
    </header>

    <section class="panel" aria-label="Tracklist input">
      <label class="field-label" for="tracklist">Tracklist</label>
      <textarea
        id="tracklist"
        spellcheck="false"
        placeholder="Artist: Song title&#10;Artist - Song title"
      ></textarea>
      <div class="actions">
        <button type="button" class="btn primary" id="find-btn">Find links</button>
        <button type="button" class="btn ghost" id="clear-btn">Clear</button>
      </div>
      <p class="hint" id="status" role="status"></p>
    </section>

    <section class="results-section" id="results-section" hidden>
      <div class="results-header">
        <h2>Links</h2>
        <div class="actions compact">
          <button type="button" class="btn primary" id="copy-all">Copy all links</button>
        </div>
      </div>
      <ol class="results" id="results"></ol>
    </section>

    <section class="history-section" id="history-section" hidden aria-label="Search history">
      <div class="results-header">
        <div class="history-heading">
          <h2>History</h2>
          <span class="history-count" id="history-count"></span>
        </div>
        <div class="actions compact">
          <button type="button" class="btn ghost small" id="clear-history">Clear history</button>
        </div>
      </div>
      <ul class="history-list" id="history-list"></ul>
    </section>
  </main>
`

const tracklistEl = document.querySelector<HTMLTextAreaElement>('#tracklist')!
const findBtn = document.querySelector<HTMLButtonElement>('#find-btn')!
const clearBtn = document.querySelector<HTMLButtonElement>('#clear-btn')!
const statusEl = document.querySelector<HTMLParagraphElement>('#status')!
const resultsSection = document.querySelector<HTMLElement>('#results-section')!
const resultsEl = document.querySelector<HTMLOListElement>('#results')!
const copyAllBtn = document.querySelector<HTMLButtonElement>('#copy-all')!
const historySection = document.querySelector<HTMLElement>('#history-section')!
const historyListEl = document.querySelector<HTMLUListElement>('#history-list')!
const historyCountEl = document.querySelector<HTMLSpanElement>('#history-count')!
const clearHistoryBtn = document.querySelector<HTMLButtonElement>('#clear-history')!

let latestResults: TrackLinks[] = []
let runId = 0
const expandedSwitchers = new Set<number>()
let historyEntries: HistoryEntry[] = loadHistory()
let activeHistoryId: string | null = null

function setStatus(message: string) {
  statusEl.textContent = message
}

function youtubeIcon(): string {
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.4.6A3 3 0 0 0 .5 6.2 31.5 31.5 0 0 0 0 12a31.5 31.5 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.6 9.4.6 9.4.6s7.5 0 9.4-.6a3 3 0 0 0 2.1-2.1A31.5 31.5 0 0 0 24 12a31.5 31.5 0 0 0-.5-5.8zM9.8 15.5v-7l6.3 3.5-6.3 3.5z"/></svg>`
}

function spotifyIcon(): string {
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.6 0 12 0zm5.5 17.3a.75.75 0 0 1-1.03.25c-2.82-1.72-6.37-2.11-10.55-1.16a.75.75 0 1 1-.33-1.46c4.55-1.03 8.45-.59 11.66 1.38a.75.75 0 0 1 .25 1zM19 14a.75.75 0 0 1-1.03.28c-3.23-1.98-8.15-2.56-11.96-1.4A.75.75 0 1 1 5.7 11.5c4.3-1.3 9.64-.67 13.3 1.58A.75.75 0 0 1 19 14zm.1-2.8c-3.87-2.3-10.26-2.51-13.95-1.39a.75.75 0 1 1-.43-1.44c4.2-1.26 11.12-1.02 15.52 1.6a.75.75 0 1 1-.74 1.23z"/></svg>`
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function renderMatchDropdown(result: TrackLinks, index: number): string {
  const optionsHtml: string[] = []
  const isNoneSelected = result.youtube === null

  if (isNoneSelected) {
    const label = result.userPicked
      ? 'None (skipped)'
      : 'No confident match — pick an option…'
    optionsHtml.push(`<option value="" selected>${escapeHtml(label)}</option>`)
  }

  result.youtubeOptions.forEach((opt, optIdx) => {
    const selected = result.youtube === opt.url ? ' selected' : ''
    const authorPart = opt.author ? ` — ${opt.author}` : ''
    const durationPart = opt.duration ? ` (${opt.duration})` : ''
    const label = `${opt.title}${authorPart}${durationPart}`
    optionsHtml.push(`<option value="${optIdx}"${selected}>${escapeHtml(label)}</option>`)
  })

  if (!isNoneSelected) {
    optionsHtml.push(`<option value="">None (skip this track)</option>`)
  }

  return `<select class="match-select" data-index="${index}" aria-label="Choose YouTube match">${optionsHtml.join('')}</select>`
}

function renderResultItem(result: TrackLinks, index: number): HTMLLIElement {
  const li = document.createElement('li')
  li.className = 'result'
  const options = result.youtubeOptions ?? []
  const isUnsure =
    !result.userPicked &&
    (result.youtubeConfidence === 'medium' || result.youtubeConfidence === 'low') &&
    options.length > 0

  if (isUnsure) {
    li.classList.add('unsure')
  } else if (!hasAnyLink(result) && options.length === 0) {
    li.classList.add('missing')
  }

  const art = result.artwork
    ? `<img class="art" src="${result.artwork}" alt="" width="48" height="48" loading="lazy" />`
    : `<div class="art placeholder" aria-hidden="true">${index + 1}</div>`

  const chips: string[] = []

  if (result.youtube) {
    chips.push(`<a class="chip youtube" href="${result.youtube}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(result.youtubeTitle ?? '')}">
      ${youtubeIcon()} YouTube
    </a>`)
  }

  if (result.spotify) {
    chips.push(`<a class="chip spotify" href="${result.spotify}" target="_blank" rel="noopener noreferrer">
      ${spotifyIcon()} Spotify
    </a>`)
  }

  if (chips.length === 0) {
    const emptyLabel = options.length > 0 ? 'Pick a match' : 'No link found'
    chips.push(`<span class="chip disabled">${emptyLabel}</span>`)
  } else {
    chips.push(`<button type="button" class="chip copy-one" data-index="${index}" title="Copy this track’s link">
      Copy
    </button>`)
  }

  const badge = isUnsure
    ? `<span class="badge unsure">${result.youtubeConfidence === 'medium' ? 'Check match' : 'Unsure match'}</span>`
    : ''

  const artistHtml = result.displayArtist
    ? `<p class="artist">${escapeHtml(result.displayArtist)}</p>`
    : ''

  const showDropdown =
    options.length > 0 &&
    (result.youtubeConfidence === 'medium' ||
      result.youtubeConfidence === 'low' ||
      Boolean(result.userPicked) ||
      expandedSwitchers.has(index))

  let matchControl = ''
  if (showDropdown) {
    matchControl = renderMatchDropdown(result, index)
  } else if (result.youtubeTitle) {
    const changeBtn =
      options.length > 1
        ? `<button type="button" class="switch-btn" data-index="${index}">Change</button>`
        : ''
    matchControl = `<div class="note-row"><p class="note">${escapeHtml(result.youtubeTitle)}</p>${changeBtn}</div>`
  }

  li.innerHTML = `
    ${art}
    <div class="meta">
      <div class="title-row">
        <p class="title">${escapeHtml(result.displayTitle)}</p>
        ${badge}
      </div>
      ${artistHtml}
      ${matchControl}
    </div>
    <div class="links">
      ${chips.join('')}
    </div>
  `
  return li
}

function updateDoneStatus() {
  const found = latestResults.filter(hasAnyLink).length
  const toReview = latestResults.filter(
    (r) =>
      !r.userPicked &&
      (r.youtubeConfidence === 'medium' || r.youtubeConfidence === 'low') &&
      (r.youtubeOptions?.length ?? 0) > 0,
  ).length
  if (toReview > 0) {
    setStatus(`Done — ${found} of ${latestResults.length} links found (${toReview} to review).`)
  } else {
    setStatus(`Done — ${found} of ${latestResults.length} links found.`)
  }
}

function renderHistory() {
  if (historyEntries.length === 0) {
    historySection.hidden = true
    historyListEl.innerHTML = ''
    return
  }

  historySection.hidden = false
  historyCountEl.textContent = String(historyEntries.length)

  const itemsHtml = historyEntries.map((entry) => {
    const trackCount = entry.results.length
    const foundCount = entry.results.filter(hasAnyLink).length
    const isActive = entry.id === activeHistoryId ? ' active' : ''
    const copyBtn =
      foundCount > 0
        ? `<button type="button" class="chip history-copy" data-id="${escapeHtml(entry.id)}" title="Copy links from this search">Copy</button>`
        : ''

    return `
      <li class="history-item${isActive}">
        <button type="button" class="history-open" data-id="${escapeHtml(entry.id)}">
          <span class="history-label">${escapeHtml(entry.label)}</span>
          <span class="history-meta">${trackCount} ${trackCount === 1 ? 'track' : 'tracks'} · ${foundCount} ${foundCount === 1 ? 'link' : 'links'} · ${escapeHtml(formatHistoryTime(entry.createdAt))}</span>
        </button>
        <div class="history-actions">
          ${copyBtn}
          <button type="button" class="chip history-delete" data-id="${escapeHtml(entry.id)}" aria-label="Delete from history" title="Remove from history">&times;</button>
        </div>
      </li>
    `
  })

  historyListEl.innerHTML = itemsHtml.join('')
}

function restoreHistoryEntry(entry: HistoryEntry) {
  runId += 1
  findBtn.disabled = false
  activeHistoryId = entry.id
  tracklistEl.value = entry.rawText

  latestResults =
    typeof structuredClone === 'function'
      ? structuredClone(entry.results)
      : (JSON.parse(JSON.stringify(entry.results)) as TrackLinks[])
  expandedSwitchers.clear()
  resultsSection.hidden = false
  resultsEl.innerHTML = ''

  latestResults.forEach((result, index) => {
    resultsEl.appendChild(renderResultItem(result, index))
  })

  updateDoneStatus()
  renderHistory()
  resultsSection.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
}

function resetResults() {
  resultsEl.innerHTML = ''
  resultsSection.hidden = true
  latestResults = []
  expandedSwitchers.clear()
  activeHistoryId = null
  renderHistory()
}

async function findLinks() {
  const rawText = tracklistEl.value
  const tracks = parseTracklist(rawText)
  if (tracks.length === 0) {
    setStatus('Paste at least one track (Artist: Title or Artist - Title).')
    resetResults()
    return
  }

  const currentRun = ++runId
  findBtn.disabled = true
  resultsSection.hidden = false
  resultsEl.innerHTML = ''
  latestResults = []
  expandedSwitchers.clear()
  activeHistoryId = null
  renderHistory()
  setStatus(`Looking up 0 / ${tracks.length}…`)

  try {
    await resolveAll(tracks, (done, total, result) => {
      if (currentRun !== runId) return
      latestResults.push(result)
      resultsEl.appendChild(renderResultItem(result, done - 1))
      setStatus(`Looking up ${done} / ${total}…`)
    })

    if (currentRun !== runId) return
    if (latestResults.length > 0) {
      const saved = addHistoryEntry(rawText, latestResults)
      activeHistoryId = saved.entry.id
      historyEntries = saved.entries
      renderHistory()
    }
    updateDoneStatus()
  } catch (error) {
    if (currentRun !== runId) return
    const message = error instanceof Error ? error.message : 'Unknown error'
    setStatus(`Lookup failed: ${message}`)
  } finally {
    if (currentRun === runId) findBtn.disabled = false
  }
}

async function copyText(text: string, label: string) {
  if (!text.trim()) {
    setStatus('No links to copy.')
    return
  }
  try {
    await navigator.clipboard.writeText(text)
    setStatus(`Copied ${label} to clipboard.`)
  } catch {
    setStatus('Could not copy — select and copy manually.')
  }
}

findBtn.addEventListener('click', () => {
  void findLinks()
})

clearBtn.addEventListener('click', () => {
  runId += 1
  tracklistEl.value = ''
  resetResults()
  findBtn.disabled = false
  setStatus('')
  tracklistEl.focus()
})

copyAllBtn.addEventListener('click', () => {
  const text = formatDirectLinks(latestResults)
  const count = text ? text.split('\n').length : 0
  void copyText(text, `${count} direct links`)
})

resultsEl.addEventListener('click', (event) => {
  const target = event.target
  if (!(target instanceof Element)) return

  const switchBtn = target.closest<HTMLButtonElement>('button.switch-btn')
  if (switchBtn) {
    const index = Number(switchBtn.dataset.index)
    const result = latestResults[index]
    const existing = resultsEl.children[index]
    if (!result || !existing) return
    expandedSwitchers.add(index)
    const replacement = renderResultItem(result, index)
    resultsEl.replaceChild(replacement, existing)
    replacement.querySelector<HTMLSelectElement>('select.match-select')?.focus()
    return
  }

  const button = target.closest<HTMLButtonElement>('button.copy-one')
  if (!button) return
  const index = Number(button.dataset.index)
  const result = latestResults[index]
  if (!result) return
  void copyText(formatDirectLinks([result]), 'link')
})

resultsEl.addEventListener('change', (event) => {
  const target = event.target
  if (!(target instanceof HTMLSelectElement) || !target.classList.contains('match-select')) {
    return
  }
  const index = Number(target.dataset.index)
  const result = latestResults[index]
  const existing = resultsEl.children[index]
  if (!result || !existing) return

  const val = target.value
  if (val === '') {
    result.youtube = null
    result.youtubeTitle = null
    result.userPicked = true
  } else {
    const chosen = result.youtubeOptions?.[Number(val)]
    if (!chosen) return
    result.youtube = chosen.url
    result.youtubeTitle = chosen.title
    result.userPicked = true
  }

  const replacement = renderResultItem(result, index)
  resultsEl.replaceChild(replacement, existing)
  replacement.querySelector<HTMLSelectElement>('select.match-select')?.focus()

  if (!findBtn.disabled) {
    updateDoneStatus()
  }

  if (activeHistoryId) {
    historyEntries = updateHistoryEntryResults(activeHistoryId, latestResults)
    renderHistory()
  }
})

historyListEl.addEventListener('click', (event) => {
  const target = event.target
  if (!(target instanceof Element)) return

  const openBtn = target.closest<HTMLButtonElement>('button.history-open')
  if (openBtn) {
    const entry = historyEntries.find((item) => item.id === openBtn.dataset.id)
    if (entry) restoreHistoryEntry(entry)
    return
  }

  const copyBtn = target.closest<HTMLButtonElement>('button.history-copy')
  if (copyBtn) {
    const entry = historyEntries.find((item) => item.id === copyBtn.dataset.id)
    if (!entry) return
    const text = formatDirectLinks(entry.results)
    const count = text ? text.split('\n').length : 0
    void copyText(text, `${count} direct links`)
    return
  }

  const deleteBtn = target.closest<HTMLButtonElement>('button.history-delete')
  if (deleteBtn && deleteBtn.dataset.id) {
    const id = deleteBtn.dataset.id
    historyEntries = deleteHistoryEntry(id)
    if (activeHistoryId === id) {
      activeHistoryId = null
    }
    renderHistory()
  }
})

clearHistoryBtn.addEventListener('click', () => {
  if (!window.confirm('Clear all saved search history?')) return
  clearHistory()
  historyEntries = []
  activeHistoryId = null
  renderHistory()
  setStatus('Search history cleared.')
})

renderHistory()

tracklistEl.addEventListener('keydown', (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
    event.preventDefault()
    void findLinks()
  }
})
