(() => {
  const TOTAL_QUESTIONS = 20;
  const TIME_LIMITS = { beginner: 15, intermediate: 20, expert: 30 };
  const LABELS = { beginner: 'BEGINNER', intermediate: 'INTERMEDIATE', expert: 'EXPERT' };
  const $ = (id) => document.getElementById(id);
  const screens = ['home-screen', 'setup-screen', 'quiz-screen', 'results-screen'];
  const state = {
    username: '', difficulty: 'beginner', questions: [], index: 0, score: 0,
    timeLeft: 15, timerId: null, locked: false, muted: false, audioContext: null,
    lastResult: null, musicNodes: []
  };

  function showScreen(id) {
    screens.forEach((screenId) => $(screenId).classList.toggle('active', screenId === id));
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function normaliseAnswer(value) {
    return value.toLocaleLowerCase('en-US')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[’']/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .replace(/\s+/g, ' ');
  }

  function answerIsCorrect(input, acceptedAnswers) {
    const normalisedInput = normaliseAnswer(input);
    return normalisedInput.length > 0 && acceptedAnswers.some((answer) => normaliseAnswer(answer) === normalisedInput);
  }

  function getAudioContext() {
    if (!state.audioContext) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (AudioContextClass) state.audioContext = new AudioContextClass();
    }
    if (state.audioContext?.state === 'suspended') state.audioContext.resume();
    return state.audioContext;
  }

  function playTone(frequency, duration = 0.12, type = 'square', volume = 0.035) {
    if (state.muted) return;
    const ctx = getAudioContext();
    if (!ctx) return;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, ctx.currentTime);
    gain.gain.setValueAtTime(volume, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    oscillator.connect(gain); gain.connect(ctx.destination);
    oscillator.start(); oscillator.stop(ctx.currentTime + duration);
  }
  function startAmbientMusic() {
    if (state.muted || state.musicNodes.length) return;
    const ctx = getAudioContext();
    if (!ctx) return;
    [110, 164.81, 220].forEach((frequency, index) => {
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.type = index === 1 ? 'triangle' : 'sine';
      oscillator.frequency.value = frequency;
      gain.gain.value = index === 0 ? 0.012 : 0.006;
      oscillator.connect(gain); gain.connect(ctx.destination); oscillator.start();
      state.musicNodes.push({ oscillator, gain });
    });
  }
  function stopAmbientMusic() {
    state.musicNodes.forEach(({ oscillator, gain }) => {
      try { gain.gain.setTargetAtTime(0, state.audioContext.currentTime, 0.03); oscillator.stop(state.audioContext.currentTime + 0.15); } catch (_) {}
    });
    state.musicNodes = [];
  }

  function playSound(kind) {
    if (kind === 'correct') { playTone(660, .11); setTimeout(() => playTone(880, .14), 90); }
    if (kind === 'incorrect') { playTone(190, .22, 'triangle', .045); }
    if (kind === 'click') playTone(420, .055, 'square', .018);
    if (kind === 'thunder') { playTone(75, .65, 'sawtooth', .055); setTimeout(() => playTone(48, .8, 'triangle', .04), 120); }
  }

  function setMuted(muted) {
    state.muted = muted;
    if (muted) stopAmbientMusic();
    else if (state.audioContext && $('home-screen').classList.contains('active') === false) startAmbientMusic();
    $('audio-toggle').setAttribute('aria-label', muted ? 'Unmute audio' : 'Mute audio');
    $('audio-label').textContent = muted ? 'SOUND OFF' : 'SOUND ON';
    $('audio-toggle').classList.toggle('muted', muted);
  }

  function chooseDifficulty(difficulty) {
    state.difficulty = difficulty;
    document.querySelectorAll('.difficulty-card').forEach((card) => {
      card.classList.toggle('selected', card.dataset.difficulty === difficulty);
    });
    playSound('click');
  }

  function shuffleAndChoose(bank) {
    const copy = [...bank];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy.slice(0, TOTAL_QUESTIONS).map(([question, answers]) => ({ question, answers }));
  }

  function startGame() {
    const username = $('username').value.trim();
    if (!username) {
      $('setup-error').textContent = 'Enter a username before beginning the trial.';
      $('username').focus();
      return;
    }
    const bank = QUESTION_BANKS[state.difficulty];
    if (!Array.isArray(bank) || bank.length < TOTAL_QUESTIONS) {
      $('setup-error').textContent = 'This question bank needs at least 20 questions.';
      return;
    }
    state.username = username;
    state.questions = shuffleAndChoose(bank);
    state.index = 0; state.score = 0; state.locked = false;
    $('setup-error').textContent = '';
    showScreen('quiz-screen');
    startAmbientMusic();
    loadQuestion();
  }

  function loadQuestion() {
    clearInterval(state.timerId);
    state.locked = false;
    const current = state.questions[state.index];
    $('progress-fill').style.width = `${((state.index + 1) / TOTAL_QUESTIONS) * 100}%`;
    $('progress-fill').parentElement.setAttribute('aria-valuenow', String(state.index + 1));
    $('question-text').textContent = current.question;
    $('answer-input').value = '';
    $('answer-input').disabled = false;
    $('submit-answer').disabled = false;
    $('feedback').textContent = '';
    $('feedback').className = 'feedback';
    $('question-tile').classList.remove('slide-out');
    state.timeLeft = TIME_LIMITS[state.difficulty];
    updateTimer();
    state.timerId = setInterval(tick, 1000);
    $('answer-input').focus({ preventScroll: true });
  }

  function updateTimer() {
    $('timer').textContent = `00:${String(state.timeLeft).padStart(2, '0')}`;
    $('timer').classList.toggle('urgent', state.timeLeft <= 5);
  }

  function tick() {
    if (state.locked) return;
    state.timeLeft -= 1;
    updateTimer();
    if (state.timeLeft <= 0) handleTimeout();
  }

  function lockAnswer() {
    state.locked = true;
    clearInterval(state.timerId);
    $('answer-input').disabled = true;
    $('submit-answer').disabled = true;
  }

  function showFeedback(correct, timedOut = false) {
    const current = state.questions[state.index];
    const feedback = $('feedback');
    feedback.className = `feedback ${correct ? 'correct' : 'incorrect'}`;
    if (correct) {
      feedback.textContent = '✓ CORRECT.';
      const reveal = document.createElement('span');
      reveal.className = 'answer-reveal';
      reveal.textContent = `Accepted answer: ${current.answers[0]}`;
      feedback.appendChild(reveal);
      state.score += 1;
      playSound('correct');
    } else {
      feedback.textContent = timedOut ? "⌛ TIME'S UP." : '✕ NOT QUITE.';
      playSound('incorrect');
      const reveal = document.createElement('span');
      reveal.className = 'answer-reveal';
      reveal.textContent = `Correct answer: ${current.answers[0]}`;
      feedback.appendChild(reveal);
    }
    const delay = timedOut ? 2300 : 1500;
    window.setTimeout(advanceQuestion, delay);
  }

  function submitAnswer() {
    if (state.locked) return;
    const answer = $('answer-input').value;
    if (!answer.trim()) {
      $('feedback').textContent = 'Type an answer before submitting.';
      $('feedback').className = 'feedback incorrect';
      $('answer-input').focus();
      return;
    }
    lockAnswer();
    showFeedback(answerIsCorrect(answer, state.questions[state.index].answers));
  }

  function handleTimeout() {
    if (state.locked) return;
    lockAnswer();
    showFeedback(false, true);
  }

  function advanceQuestion() {
    if (state.index + 1 >= TOTAL_QUESTIONS) {
      finishGame();
      return;
    }
    $('question-tile').classList.add('slide-out');
    window.setTimeout(() => { state.index += 1; loadQuestion(); }, 280);
  }

  function finishGame() {
    clearInterval(state.timerId);
    const percentage = Math.round((state.score / TOTAL_QUESTIONS) * 100);
    state.lastResult = { score: state.score, percentage };
    $('result-player').textContent = state.username.toUpperCase();
    $('score-fraction').textContent = `${state.score} / ${TOTAL_QUESTIONS}`;
    $('score-percent').textContent = `${percentage}%`;
    const art = $('result-art');
    art.className = 'result-art';

    if (percentage === 100) {
      $('result-heading').textContent = 'WORTHY.';
      $('result-message').textContent = 'The hammer rises. The storm answers. You have proven yourself worthy.';
      art.classList.add('full-lift');
      window.setTimeout(() => playSound('thunder'), 450);
    } else if (percentage >= 75) {
      $('result-heading').textContent = 'NEARLY WORTHY';
      $('result-message').textContent = 'The hammer stirs beneath your hand, but its full power remains beyond your grasp.';
      art.classList.add('partial-lift');
      window.setTimeout(() => { art.classList.remove('partial-lift'); }, 1900);
    } else if (percentage >= 50) {
      $('result-heading').textContent = 'THE HAMMER STIRS';
      $('result-message').textContent = 'You have knowledge worth recognising. Keep learning; the hammer has not given its answer yet.';
      art.classList.add('small-lift');
    } else {
      $('result-heading').textContent = 'NOT WORTHY... YET';
      $('result-message').textContent = 'The hammer remains where it rests. Every legend begins somewhere. Return when you are ready.';
    }
    showScreen('results-screen');
  }

  function goHome() {
    clearInterval(state.timerId);
    showScreen('home-screen');
  }

  $('home-start').addEventListener('click', () => { playSound('click'); showScreen('setup-screen'); startAmbientMusic(); });
  $('setup-back').addEventListener('click', goHome);
  $('setup-start').addEventListener('click', startGame);
  $('difficulty-options').addEventListener('click', (event) => {
    const card = event.target.closest('.difficulty-card');
    if (card) chooseDifficulty(card.dataset.difficulty);
  });
  $('submit-answer').addEventListener('click', submitAnswer);
  $('answer-input').addEventListener('keydown', (event) => { if (event.key === 'Enter') submitAnswer(); });
  $('audio-toggle').addEventListener('click', () => setMuted(!state.muted));
  $('replay-button').addEventListener('click', () => { showScreen('setup-screen'); $('username').value = state.username; });
  $('home-button').addEventListener('click', goHome);
 
  document.addEventListener('pointerdown', () => { if (!state.muted) getAudioContext(); }, { once: true });
  setMuted(false);
})();
