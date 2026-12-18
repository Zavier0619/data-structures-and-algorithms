'use strict';

// Each peg is represented by an explicit LIFO Stack ADT.
class DiskStack {
  constructor(items = []) { this.items = [...items]; }
  push(disk) { this.items.push(disk); return disk; }
  pop() { return this.items.pop(); }
  peek() { return this.items.length ? this.items[this.items.length - 1] : null; }
  isEmpty() { return this.items.length === 0; }
  size() { return this.items.length; }
  clone() { return new DiskStack(this.items); }
}

const PEG_NAMES = ['A', 'B', 'C'];
const PEG_ROLES = ['Source', 'Spare', 'Target'];
const NORMAL_CHALLENGE_MS = 20 * 60 * 1000;
const testDuration = Number(new URLSearchParams(window.location.search).get('testTimer'));
const TEST_TIMER_REAL_MS = Number.isFinite(testDuration) && testDuration >= 1000 && testDuration <= 120000
  ? testDuration : null;
const CHALLENGE_DURATION_MS = TEST_TIMER_REAL_MS || NORMAL_CHALLENGE_MS;
// In QA mode, compress real time while preserving the displayed 20:00 → 00:00 challenge clock.
const TIMER_SCALE = TEST_TIMER_REAL_MS ? NORMAL_CHALLENGE_MS / TEST_TIMER_REAL_MS : 1;

let diskCount = 3;
let pegs = createInitialPegs(diskCount);
let selectedPeg = null;
let hintMove = null;
let moveCount = 0;
let totalMovesExecuted = 0;
let totalHints = 0;
let puzzlesCompleted = 0;
let completedDifficulties = new Set();
let moveHistory = [];
let activityLog = [];
let undoHistory = [];
let puzzleCompleted = false;
let challengeStarted = false;
let challengeEnded = false;
let challengeDeadline = null;
let remainingMs = NORMAL_CHALLENGE_MS;
let timerInterval = null;
let learningIndex = 0;
let learningMoves = [];
let learningInterval = null;
let learningPlaying = false;
let lastFocusedElement = null;

const $ = (id) => document.getElementById(id);

function createInitialPegs(n) {
  return [new DiskStack(Array.from({ length: n }, (_, i) => n - i)), new DiskStack(), new DiskStack()];
}
function clonePegs(source = pegs) { return source.map((stack) => stack.clone()); }
function snapshotPegs() { return pegs.map((stack) => [...stack.items]); }
function restorePegs(snapshot) { pegs = snapshot.map((items) => new DiskStack(items)); }
function minimumMoves(n) { return (2 ** n) - 1; }
function formatTime(ms) {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

// Recursive solver: move n-1 to spare, move largest, then move n-1 to target.
function solveHanoi(n, from, spare, target, result = []) {
  if (n === 1) {
    result.push({ disk: 1, from, to: target });
    return result;
  }
  solveHanoi(n - 1, from, target, spare, result);
  result.push({ disk: n, from, to: target });
  solveHanoi(n - 1, spare, from, target, result);
  return result;
}

function stacksToPositions(stacks, n) {
  const positions = Array(n + 1).fill(-1);
  stacks.forEach((stack, pegIndex) => stack.items.forEach((disk) => { positions[disk] = pegIndex; }));
  return positions;
}
function positionsToStacks(positions, n) {
  const result = [new DiskStack(), new DiskStack(), new DiskStack()];
  for (let disk = n; disk >= 1; disk--) result[positions[disk]].push(disk);
  return result;
}
function encodePositions(positions) { return positions.slice(1).join(''); }

// Breadth-first search returns a shortest legal route from any current state to Peg C.
// At n <= 5, the state space contains at most 3^5 = 243 states.
function shortestRouteFromCurrent() {
  const start = stacksToPositions(pegs, diskCount);
  const startKey = encodePositions(start);
  const goal = Array(diskCount + 1).fill(2);
  const goalKey = encodePositions(goal);
  if (startKey === goalKey) return [];
  const queue = [start];
  const parent = new Map([[startKey, null]]);
  const moveUsed = new Map();
  let found = false;

  for (let head = 0; head < queue.length && !found; head++) {
    const state = queue[head];
    const key = encodePositions(state);
    const topDisk = [null, null, null];
    for (let disk = 1; disk <= diskCount; disk++) {
      const peg = state[disk];
      if (topDisk[peg] === null || disk < topDisk[peg]) topDisk[peg] = disk;
    }
    for (let from = 0; from < 3 && !found; from++) {
      const disk = topDisk[from];
      if (disk === null) continue;
      for (let to = 0; to < 3; to++) {
        if (to === from) continue;
        const destinationTop = topDisk[to];
        if (destinationTop !== null && destinationTop < disk) continue;
        const next = [...state];
        next[disk] = to;
        const nextKey = encodePositions(next);
        if (parent.has(nextKey)) continue;
        parent.set(nextKey, key);
        moveUsed.set(nextKey, { disk, from, to });
        if (nextKey === goalKey) { found = true; break; }
        queue.push(next);
      }
    }
  }
  if (!found) return [];
  const route = [];
  let cursor = goalKey;
  while (cursor !== startKey) {
    route.push(moveUsed.get(cursor));
    cursor = parent.get(cursor);
  }
  return route.reverse();
}

function canPlay() { return challengeStarted && !challengeEnded && !puzzleCompleted; }
function addLog(message, type = 'move') {
  activityLog.unshift({ message, type, time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) });
  activityLog = activityLog.slice(0, 24);
  renderHistory();
}
function showStatus(message, type = 'info') {
  const box = $('status-message');
  box.className = `status-message ${type}`;
  $('status-text').textContent = message;
}
function showBoardInstruction(message) { $('board-instruction-text').textContent = message; }

function renderDisk(disk, isSelected = false, isHint = false) {
  const el = document.createElement('span');
  el.className = `disk disk-${disk}${isSelected ? ' selected' : ''}${isHint ? ' hint-disk' : ''}`;
  el.style.setProperty('--disk-index', String(disk));
  el.textContent = `Disk ${disk}`;
  el.setAttribute('aria-hidden', 'true');
  return el;
}
function renderBoard() {
  for (let pegIndex = 0; pegIndex < 3; pegIndex++) {
    const stackElement = $(`game-stack-${pegIndex}`);
    stackElement.replaceChildren();
    pegs[pegIndex].items.forEach((disk) => {
      const isTop = pegs[pegIndex].peek() === disk;
      stackElement.appendChild(renderDisk(disk, selectedPeg === pegIndex && isTop, hintMove && hintMove.from === pegIndex && hintMove.disk === disk));
    });
    const pegButton = document.querySelector(`.peg-column[data-peg="${pegIndex}"]`);
    pegButton.classList.toggle('selected-peg', selectedPeg === pegIndex);
    pegButton.classList.toggle('hint-target', Boolean(hintMove && hintMove.to === pegIndex));
    pegButton.setAttribute('aria-pressed', selectedPeg === pegIndex ? 'true' : 'false');
    pegButton.disabled = !canPlay();
  }
  $('move-count').textContent = String(moveCount);
  $('minimum-count').textContent = String(minimumMoves(diskCount));
  const ratio = Math.min(100, Math.round((moveCount / minimumMoves(diskCount)) * 100));
  $('progress-percent').textContent = `${ratio}%`;
  $('progress-bar').style.width = `${ratio}%`;
  $('move-gap').textContent = moveCount <= minimumMoves(diskCount)
    ? `${minimumMoves(diskCount) - moveCount} moves to optimal baseline`
    : `${moveCount - minimumMoves(diskCount)} moves above optimal baseline`;
  $('undo-button').disabled = !canPlay() || undoHistory.length === 0;
  $('hint-button').disabled = !canPlay();
  $('restart-button').disabled = challengeEnded;
  $('hint-cost').textContent = `${totalHints} used`;
}
function renderHistory() {
  const list = $('move-history');
  list.replaceChildren();
  if (!activityLog.length) {
    const empty = document.createElement('li');
    empty.className = 'empty-history';
    empty.textContent = 'Your moves will appear here.';
    list.appendChild(empty);
  } else {
    activityLog.forEach((item) => {
      const li = document.createElement('li');
      li.className = `${item.type}-event`;
      li.textContent = `${item.time} · ${item.message}`;
      list.appendChild(li);
    });
  }
  $('log-count').textContent = `${activityLog.length} event${activityLog.length === 1 ? '' : 's'}`;
}
function renderSession() {
  $('puzzles-completed').textContent = String(puzzlesCompleted);
  $('total-moves').textContent = String(totalMovesExecuted);
  $('total-hints').textContent = String(totalHints);
  const cleared = [...completedDifficulties].sort((a, b) => a - b);
  const container = $('cleared-level-list');
  container.replaceChildren();
  if (!cleared.length) {
    const span = document.createElement('span');
    span.className = 'level-empty';
    span.textContent = 'No levels cleared yet';
    container.appendChild(span);
  } else {
    cleared.forEach((level) => {
      const span = document.createElement('span');
      span.className = 'level-pill';
      span.textContent = `${level} disks`;
      container.appendChild(span);
    });
  }
  $('session-chip').textContent = challengeEnded ? 'FINISHED' : challengeStarted ? 'IN PROGRESS' : 'READY';
  $('session-chip').classList.toggle('running', challengeStarted && !challengeEnded);
}
function renderDifficulty() {
  document.querySelectorAll('.difficulty-button').forEach((button) => {
    const active = Number(button.dataset.difficulty) === diskCount;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
    button.disabled = challengeEnded;
  });
}
function renderAll() {
  renderBoard(); renderSession(); renderDifficulty(); renderLearning();
}

function handlePegClick(destinationPeg) {
  if (!canPlay()) {
    if (!challengeStarted) showStatus('Click “Start Challenge” to begin the timed game.', 'info');
    else if (challengeEnded) showStatus('The challenge has ended. Gameplay is locked.', 'error');
    return;
  }
  hintMove = null;
  if (selectedPeg === null) {
    if (pegs[destinationPeg].isEmpty()) {
      const message = `Peg ${PEG_NAMES[destinationPeg]} is empty. Source peg contains no disks.`;
      showStatus(message, 'error'); addLog(`Rejected: ${message}`, 'error');
      return;
    }
    selectedPeg = destinationPeg;
    const disk = pegs[destinationPeg].peek();
    showBoardInstruction(`Disk ${disk} selected on Peg ${PEG_NAMES[destinationPeg]}. Choose a destination peg.`);
    showStatus(`Disk ${disk} selected. Choose a destination peg.`, 'info');
    renderBoard();
    return;
  }
  if (selectedPeg === destinationPeg) {
    selectedPeg = null;
    showBoardInstruction('Selection cleared. Select a source peg, then a destination peg.');
    showStatus('Selection cleared. Choose a source peg.', 'info');
    renderBoard();
    return;
  }
  const source = pegs[selectedPeg];
  const target = pegs[destinationPeg];
  const disk = source.peek();
  if (disk === null) {
    selectedPeg = null;
    const message = `Peg ${PEG_NAMES[selectedPeg ?? destinationPeg]} is empty. Select a peg with a disk.`;
    showStatus(message, 'error'); addLog(`Rejected: ${message}`, 'error'); renderBoard(); return;
  }
  const targetTop = target.peek();
  if (targetTop !== null && targetTop < disk) {
    const message = `Illegal move: Disk ${disk} cannot be placed on smaller Disk ${targetTop}.`;
    showStatus(message, 'error'); addLog(`Rejected: ${message}`, 'error');
    selectedPeg = null;
    showBoardInstruction('Illegal move blocked. Select another source peg.');
    renderBoard();
    return;
  }
  const from = selectedPeg;
  undoHistory.push(snapshotPegs());
  const movedDisk = source.pop();
  target.push(movedDisk);
  moveCount += 1;
  totalMovesExecuted += 1;
  moveHistory.push({ disk: movedDisk, from, to: destinationPeg });
  selectedPeg = null;
  showBoardInstruction('Select a source peg, then select a destination peg.');
  showStatus(`Valid move: Disk ${movedDisk} moved from Peg ${PEG_NAMES[from]} to Peg ${PEG_NAMES[destinationPeg]}.`, 'success');
  addLog(`Move ${moveCount}: Disk ${movedDisk} from Peg ${PEG_NAMES[from]} to Peg ${PEG_NAMES[destinationPeg]}`, 'move');
  renderBoard(); renderSession();
  checkPuzzleCompletion();
}

function checkPuzzleCompletion() {
  if (puzzleCompleted || pegs[2].size() !== diskCount) return;
  puzzleCompleted = true;
  puzzlesCompleted += 1;
  completedDifficulties.add(diskCount);
  selectedPeg = null;
  stopLearningAutoplay();
  const optimal = minimumMoves(diskCount);
  const optimalText = moveCount === optimal
    ? `Perfect solution — you matched the ${optimal}-move minimum!`
    : `You solved it in ${moveCount} moves. The mathematical minimum is ${optimal}.`;
  $('completion-title').textContent = `${diskCount}-disk puzzle completed!`;
  $('completion-copy').textContent = optimalText;
  $('completion-banner').hidden = false;
  const nextButton = $('next-level-button');
  if (diskCount < 5) {
    nextButton.hidden = false;
    nextButton.textContent = `Continue to ${diskCount + 1} disks →`;
  } else {
    nextButton.hidden = true;
  }
  showStatus(`Puzzle complete. ${optimalText}`, 'success');
  addLog(`Completed ${diskCount}-disk level in ${moveCount} moves`, 'move');
  renderBoard(); renderSession();
}

function undoMove() {
  if (!canPlay() || undoHistory.length === 0) return;
  const lastMove = moveHistory[moveHistory.length - 1];
  restorePegs(undoHistory.pop());
  moveHistory.pop();
  moveCount = Math.max(0, moveCount - 1);
  selectedPeg = null; hintMove = null;
  showStatus(`Undo complete. The previous move (Disk ${lastMove.disk}, Peg ${PEG_NAMES[lastMove.from]} → Peg ${PEG_NAMES[lastMove.to]}) has been reverted.`, 'info');
  addLog(`Undo: reverted the previous move of Disk ${lastMove.disk}`, 'undo');
  showBoardInstruction('Previous move restored. Select a source peg to continue.');
  renderBoard();
}
function restartPuzzle() {
  if (challengeEnded) return;
  pegs = createInitialPegs(diskCount);
  selectedPeg = null; hintMove = null; moveCount = 0; moveHistory = []; undoHistory = []; puzzleCompleted = false;
  $('completion-banner').hidden = true;
  showBoardInstruction('Puzzle restarted. Select a source peg, then a destination peg.');
  showStatus('Puzzle restarted. The global challenge timer has not been reset.', 'info');
  addLog(`Restarted the ${diskCount}-disk puzzle`, 'undo');
  renderBoard();
}
function setDifficulty(n) {
  if (![3, 4, 5].includes(n) || challengeEnded) return;
  if (n === diskCount) return;
  diskCount = n;
  pegs = createInitialPegs(n);
  selectedPeg = null; hintMove = null; moveCount = 0; moveHistory = []; undoHistory = []; puzzleCompleted = false;
  $('completion-banner').hidden = true;
  $('completion-banner').querySelector('#next-level-button').hidden = true;
  showBoardInstruction(`Difficulty changed to ${n} disks. The global timer continues.`, 'info');
  showStatus(`Difficulty changed to ${n} disks. Your 20-minute challenge clock continues without resetting.`, 'info');
  addLog(`Switched to ${n}-disk difficulty`, 'undo');
  prepareLearning();
  renderAll();
}
function requestHint() {
  if (!canPlay()) return;
  const route = shortestRouteFromCurrent();
  if (!route.length) {
    showStatus('All disks are already on the target peg.', 'success');
    return;
  }
  const next = route[0];
  totalHints += 1;
  hintMove = next;
  const message = `Hint: Move Disk ${next.disk} from Peg ${PEG_NAMES[next.from]} to Peg ${PEG_NAMES[next.to]}.`;
  showStatus(message, 'info');
  addLog(`Hint ${totalHints}: ${message}`, 'undo');
  renderBoard(); renderSession();
}

function updateTimer() {
  if (!challengeStarted || challengeEnded) return;
  remainingMs = Math.max(0, (challengeDeadline - Date.now()) * TIMER_SCALE);
  $('timer-display').textContent = formatTime(remainingMs);
  const card = $('timer-card');
  card.classList.toggle('warning', remainingMs <= 5 * 60 * 1000 && remainingMs > 60 * 1000);
  card.classList.toggle('urgent', remainingMs <= 60 * 1000);
  if (remainingMs <= 60 * 1000) {
    $('timer-alert').hidden = false;
    $('timer-alert').className = 'timer-alert urgent-alert';
    $('timer-alert').textContent = 'Final minute! The challenge will end at 00:00. Finish your current move carefully.';
  } else if (remainingMs <= 5 * 60 * 1000) {
    $('timer-alert').hidden = false;
    $('timer-alert').className = 'timer-alert';
    $('timer-alert').textContent = 'Five minutes remaining. Review your next moves and keep your solution on track.';
  } else {
    $('timer-alert').hidden = true;
  }
  if (remainingMs <= 0) endChallenge();
}
function startChallenge() {
  if (challengeStarted || challengeEnded) return;
  challengeStarted = true;
  challengeDeadline = Date.now() + CHALLENGE_DURATION_MS;
  remainingMs = CHALLENGE_DURATION_MS;
  $('start-button').disabled = true;
  $('start-button').textContent = 'Challenge running';
  $('timer-state').textContent = 'Running';
  showStatus('The 20-minute challenge has started. The clock will continue through hints, undo, restarts, difficulty changes, and learning playback.', 'success');
  addLog('Challenge started — global countdown running', 'move');
  renderBoard(); renderSession();
  updateTimer();
  timerInterval = window.setInterval(updateTimer, 200);
}
function endChallenge() {
  if (challengeEnded) return;
  challengeEnded = true;
  remainingMs = 0;
  if (timerInterval) window.clearInterval(timerInterval);
  timerInterval = null;
  stopLearningAutoplay();
  selectedPeg = null; hintMove = null;
  $('timer-display').textContent = '00:00';
  $('timer-state').textContent = 'Finished';
  $('timer-card').classList.remove('warning');
  $('timer-card').classList.add('urgent');
  $('timer-alert').hidden = false;
  $('timer-alert').className = 'timer-alert urgent-alert';
  $('timer-alert').textContent = 'The 20-minute challenge has ended. All gameplay and automated playback are now stopped.';
  $('start-button').disabled = true;
  $('next-level-button').disabled = true;
  showStatus('Time is up. Gameplay and learning autoplay are locked. Review your final challenge summary.', 'error');
  addLog('Challenge ended at 00:00 — gameplay locked', 'error');
  renderBoard(); renderSession(); renderDifficulty();
  $('summary-puzzles').textContent = String(puzzlesCompleted);
  $('summary-levels').textContent = String(completedDifficulties.size);
  $('summary-moves').textContent = String(totalMovesExecuted);
  $('summary-hints').textContent = String(totalHints);
  lastFocusedElement = document.activeElement;
  $('summary-modal').hidden = false;
  $('summary-close').focus();
}

function prepareLearning() {
  learningMoves = solveHanoi(diskCount, 0, 1, 2, []);
  learningIndex = 0;
  stopLearningAutoplay();
}
function renderLearning() {
  const practicePegs = createInitialPegs(diskCount);
  for (let i = 0; i < learningIndex; i++) {
    const step = learningMoves[i];
    practicePegs[step.from].pop();
    practicePegs[step.to].push(step.disk);
  }
  practicePegs.forEach((stack, pegIndex) => {
    const target = $(`learning-stack-${pegIndex}`);
    target.replaceChildren();
    stack.items.forEach((disk) => target.appendChild(renderDisk(disk)));
  });
  $('learning-step-label').textContent = `Step ${learningIndex} of ${learningMoves.length}`;
  $('solution-count').textContent = `${learningMoves.length} moves`;
  const step = learningIndex > 0 ? learningMoves[learningIndex - 1] : null;
  $('learning-step-caption').textContent = step
    ? `Disk ${step.disk} moved: Peg ${PEG_NAMES[step.from]} → Peg ${PEG_NAMES[step.to]}`
    : 'Initial configuration';
  $('current-move-text').textContent = step
    ? `Move Disk ${step.disk} from Peg ${PEG_NAMES[step.from]} to Peg ${PEG_NAMES[step.to]}.`
    : 'Press Next or Autoplay to begin.';
  $('previous-step').disabled = learningIndex === 0;
  $('next-step').disabled = learningIndex === learningMoves.length;
  $('autoplay-button').disabled = learningIndex === learningMoves.length || learningPlaying;
  $('pause-button').disabled = !learningPlaying;
  const list = $('solution-list');
  list.replaceChildren();
  learningMoves.forEach((move, index) => {
    const li = document.createElement('li');
    if (index === learningIndex - 1) li.classList.add('active-step');
    li.textContent = `Disk ${move.disk}: Peg ${PEG_NAMES[move.from]} → Peg ${PEG_NAMES[move.to]}`;
    list.appendChild(li);
  });
}
function stepLearning(direction) {
  if (challengeEnded) return;
  stopLearningAutoplay();
  learningIndex = Math.max(0, Math.min(learningMoves.length, learningIndex + direction));
  renderLearning();
}
function startLearningAutoplay() {
  if (challengeEnded || learningIndex >= learningMoves.length || learningPlaying) return;
  learningPlaying = true;
  renderLearning();
  learningInterval = window.setInterval(() => {
    if (challengeEnded) { stopLearningAutoplay(); return; }
    if (learningIndex >= learningMoves.length) { stopLearningAutoplay(); return; }
    learningIndex += 1;
    renderLearning();
    if (learningIndex >= learningMoves.length) stopLearningAutoplay();
  }, 900);
}
function stopLearningAutoplay() {
  if (learningInterval) window.clearInterval(learningInterval);
  learningInterval = null;
  learningPlaying = false;
  if (document.getElementById('pause-button')) renderLearningControlsOnly();
}
function renderLearningControlsOnly() {
  $('autoplay-button').disabled = challengeEnded || learningIndex === learningMoves.length || learningPlaying;
  $('pause-button').disabled = !learningPlaying || challengeEnded;
}

function bindEvents() {
  document.querySelectorAll('.peg-column[data-peg]').forEach((button) => {
    button.addEventListener('click', () => handlePegClick(Number(button.dataset.peg)));
  });
  document.querySelectorAll('.difficulty-button').forEach((button) => {
    button.addEventListener('click', () => setDifficulty(Number(button.dataset.difficulty)));
  });
  $('start-button').addEventListener('click', startChallenge);
  $('hint-button').addEventListener('click', requestHint);
  $('undo-button').addEventListener('click', undoMove);
  $('restart-button').addEventListener('click', restartPuzzle);
  $('next-level-button').addEventListener('click', () => setDifficulty(Math.min(5, diskCount + 1)));
  $('previous-step').addEventListener('click', () => stepLearning(-1));
  $('next-step').addEventListener('click', () => stepLearning(1));
  $('autoplay-button').addEventListener('click', startLearningAutoplay);
  $('pause-button').addEventListener('click', () => { stopLearningAutoplay(); renderLearning(); });
  $('summary-close').addEventListener('click', () => {
    $('summary-modal').hidden = true;
    if (lastFocusedElement && typeof lastFocusedElement.focus === 'function') lastFocusedElement.focus();
  });
}

function init() {
  bindEvents();
  prepareLearning();
  renderAll();
  $('timer-display').textContent = formatTime(NORMAL_CHALLENGE_MS);
  $('timer-state').textContent = 'Not started';
}

// Expose small read-only diagnostics for automated tests and classroom code inspection.
window.HanoiApp = Object.freeze({
  minimumMoves,
  solveHanoi,
  DiskStack,
  getState: () => ({ diskCount, moveCount, totalMovesExecuted, totalHints, puzzlesCompleted, completedDifficulties: [...completedDifficulties], challengeStarted, challengeEnded, remainingMs, pegs: snapshotPegs() })
});

document.addEventListener('DOMContentLoaded', init);
